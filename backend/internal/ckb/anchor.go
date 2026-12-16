package ckb

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/decred/dcrd/dcrec/secp256k1/v4"
	"github.com/decred/dcrd/dcrec/secp256k1/v4/ecdsa"
)

// AnchorMagic prefixes every On-Chain Memory Proof cell data: "INFM" (4 bytes) || sha256(bundle) (32 bytes).
var AnchorMagic = []byte("INFM")

// Standard CKB Testnet (Aggron/Meepo) genesis secp256k1_blake160_sighash_all dep_group.
const TestnetSecp256k1DepTxHash = "0xf8de3bb47d055cdf460d93a2a6e1b05f7432f9777c8c474abf4eec1d4aee5d37"

type Anchorer struct {
	Client  *Client
	PrivKey *secp256k1.PrivateKey
	Lock    *Script
	Address string
	mu      sync.Mutex
}

func GenerateKeyFile(path string) (string, error) {
	if _, err := os.Stat(path); err == nil {
		return "", fmt.Errorf("%s already exists", path)
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return "", err
	}
	k, err := secp256k1.GeneratePrivateKey()
	if err != nil {
		return "", err
	}
	hexKey := "0x" + hex.EncodeToString(k.Serialize())
	if err := os.WriteFile(path, []byte(hexKey+"\n"), 0o600); err != nil {
		return "", err
	}
	return AddressFromPrivKey(k)
}

func AddressFromPrivKey(k *secp256k1.PrivateKey) (string, error) {
	lock := LockFromPrivKey(k)
	return EncodeAddress("ckt", lock)
}

func LockFromPrivKey(k *secp256k1.PrivateKey) *Script {
	pub := k.PubKey().SerializeCompressed()
	h := Hash(pub)
	return &Script{
		CodeHash: Secp256k1CodeHash,
		HashType: "type",
		Args:     "0x" + hex.EncodeToString(h[:20]),
	}
}

func NewAnchorer(rpcURL, keyFile string) (*Anchorer, error) {
	raw, err := os.ReadFile(keyFile)
	if err != nil {
		return nil, err
	}
	keyHex := strings.TrimPrefix(strings.TrimSpace(string(raw)), "0x")
	kb, err := hex.DecodeString(keyHex)
	if err != nil || len(kb) != 32 {
		return nil, errors.New("invalid 32-byte hex private key")
	}
	priv := secp256k1.PrivKeyFromBytes(kb)
	lock := LockFromPrivKey(priv)
	addr, err := EncodeAddress("ckt", lock)
	if err != nil {
		return nil, err
	}
	return &Anchorer{
		Client:  NewClient(rpcURL),
		PrivKey: priv,
		Lock:    lock,
		Address: addr,
	}, nil
}

func AnchorPayload(sha256Hex string) ([]byte, error) {
	h, err := hex.DecodeString(strings.TrimPrefix(strings.TrimSpace(sha256Hex), "0x"))
	if err != nil || len(h) != 32 {
		return nil, errors.New("sha256 must be 32 bytes hex")
	}
	out := make([]byte, 0, 36)
	out = append(out, AnchorMagic...)
	out = append(out, h...)
	return out, nil
}

// Anchor broadcasts a CKB Testnet transaction containing an output cell with data `"INFM" || sha256`
// and waits for commitment (or returns txHash if still pending when ctx times out).
func (a *Anchorer) Anchor(ctx context.Context, sha256Hex string) (string, string, error) {
	data, err := AnchorPayload(sha256Hex)
	if err != nil {
		return "", "", err
	}
	a.mu.Lock()
	defer a.mu.Unlock()

	cells, err := a.Client.GetCells(ctx, a.Lock, nil, 100)
	if err != nil {
		return "", "", fmt.Errorf("fetch live cells: %w", err)
	}

	// Occupied capacity for anchor cell: 8 (capacity) + 53 (secp256k1 lock) + 36 (data) = 97 CKB
	anchorCap := uint64(97) * ShannonPerCKB
	minChangeCap := uint64(61) * ShannonPerCKB
	fee := uint64(5000) // ~0.00005 CKB (generous for ~500B tx)

	var selected []LiveCell
	var totalIn uint64
	for _, cell := range cells {
		if cell.Output.Type != nil {
			continue // skip UDT cells!
		}
		selected = append(selected, cell)
		totalIn += ParseHexUint64(cell.Output.Capacity)
		if totalIn >= anchorCap+minChangeCap+fee {
			break
		}
	}
	if totalIn < anchorCap+fee {
		return "", "", fmt.Errorf("insufficient CKB balance in anchor wallet %s (have %.2f CKB, need >= 158 CKB)", a.Address, float64(totalIn)/float64(ShannonPerCKB))
	}

	tx := &Transaction{
		Version: "0x0",
		CellDeps: []CellDep{
			{
				OutPoint: OutPoint{TxHash: TestnetSecp256k1DepTxHash, Index: "0x0"},
				DepType:  "dep_group",
			},
		},
		HeaderDeps: []string{},
		Inputs:     make([]CellInput, 0, len(selected)),
		Outputs: []CellOutput{
			{Capacity: HexUint64(anchorCap), Lock: a.Lock},
		},
		OutputsData: []string{"0x" + hex.EncodeToString(data)},
		Witnesses:   make([]string, len(selected)),
	}
	for _, cell := range selected {
		tx.Inputs = append(tx.Inputs, CellInput{
			PreviousOutput: cell.OutPoint,
			Since:          "0x0",
		})
	}
	changeCap := totalIn - anchorCap - fee
	if changeCap >= minChangeCap {
		tx.Outputs = append(tx.Outputs, CellOutput{Capacity: HexUint64(changeCap), Lock: a.Lock})
		tx.OutputsData = append(tx.OutputsData, "0x")
	} else {
		// Absorb tiny remainder into anchor output capacity
		tx.Outputs[0].Capacity = HexUint64(anchorCap + changeCap)
	}

	if err := signSingleLockTx(tx, a.PrivKey); err != nil {
		return "", "", fmt.Errorf("sign anchor tx: %w", err)
	}

	txHash, err := a.Client.SendTransaction(ctx, tx)
	if err != nil {
		return "", "", fmt.Errorf("broadcast anchor tx: %w", err)
	}

	// Poll briefly (up to 45s) for committed status
	waitCtx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	status := "pending"
	tick := time.NewTicker(3 * time.Second)
	defer tick.Stop()
	for {
		r, err := a.Client.GetTransaction(waitCtx, txHash)
		if err == nil && r != nil && r.TxStatus != nil {
			status = r.TxStatus.Status
			if status == "committed" {
				return txHash, status, nil
			}
		}
		select {
		case <-waitCtx.Done():
			return txHash, status, nil
		case <-tick.C:
		}
	}
}

func (a *Anchorer) Verify(ctx context.Context, txHash, sha256Hex string) (bool, string, error) {
	want, err := AnchorPayload(sha256Hex)
	if err != nil {
		return false, "", err
	}
	r, err := a.Client.GetTransaction(ctx, txHash)
	if err != nil {
		return false, "", err
	}
	if r == nil || r.Transaction == nil || r.TxStatus == nil {
		return false, "unknown", nil
	}
	for _, od := range r.Transaction.OutputsData {
		b, err := hex.DecodeString(strings.TrimPrefix(od, "0x"))
		if err == nil && bytes.Equal(b, want) {
			return true, r.TxStatus.Status, nil
		}
	}
	return false, r.TxStatus.Status, nil
}

// --- Pure-Go CKB Molecule Serialization & Secp256k1 SighashAll Signing ---

func signSingleLockTx(tx *Transaction, priv *secp256k1.PrivateKey) error {
	rawMol, err := molRawTransaction(tx)
	if err != nil {
		return err
	}
	txHash := Hash(rawMol)

	// WitnessArgs with 65 zero bytes lock placeholder
	zeroLock := make([]byte, 65)
	zeroWit := molWitnessArgs(zeroLock)

	h := NewCKBHasher()
	_, _ = h.Write(txHash[:])
	var lenBuf [8]byte
	binary.LittleEndian.PutUint64(lenBuf[:], uint64(len(zeroWit)))
	_, _ = h.Write(lenBuf[:])
	_, _ = h.Write(zeroWit)
	for i := 1; i < len(tx.Witnesses); i++ {
		wBytes, _ := hex.DecodeString(strings.TrimPrefix(tx.Witnesses[i], "0x"))
		binary.LittleEndian.PutUint64(lenBuf[:], uint64(len(wBytes)))
		_, _ = h.Write(lenBuf[:])
		_, _ = h.Write(wBytes)
	}
	msg := h.Sum32()

	// decred SignCompact returns [headerByte, R(32), S(32)] where headerByte = 27 + recID (+ 4 if compressed)
	compact := ecdsa.SignCompact(priv, msg[:], true)
	recID := (compact[0] - 27) & 3
	ckbSig := make([]byte, 65)
	copy(ckbSig[0:64], compact[1:65])
	ckbSig[64] = recID

	signedWit := molWitnessArgs(ckbSig)
	tx.Witnesses[0] = "0x" + hex.EncodeToString(signedWit)
	for i := 1; i < len(tx.Witnesses); i++ {
		if tx.Witnesses[i] == "" {
			tx.Witnesses[i] = "0x"
		}
	}
	return nil
}

func molTable(fields [][]byte) []byte {
	headerSize := 4 + 4*len(fields)
	total := headerSize
	for _, f := range fields {
		total += len(f)
	}
	out := make([]byte, 0, total)
	out = binary.LittleEndian.AppendUint32(out, uint32(total))
	offset := headerSize
	for _, f := range fields {
		out = binary.LittleEndian.AppendUint32(out, uint32(offset))
		offset += len(f)
	}
	for _, f := range fields {
		out = append(out, f...)
	}
	return out
}

func molFixVec(items [][]byte) []byte {
	out := make([]byte, 0, 4+len(items)*32)
	out = binary.LittleEndian.AppendUint32(out, uint32(len(items)))
	for _, it := range items {
		out = append(out, it...)
	}
	return out
}

func molBytes(b []byte) []byte {
	out := make([]byte, 0, 4+len(b))
	out = binary.LittleEndian.AppendUint32(out, uint32(len(b)))
	return append(out, b...)
}

func molDynVec(items [][]byte) []byte {
	return molTable(items)
}

func molScript(s *Script) ([]byte, error) {
	if s == nil {
		return nil, nil
	}
	code, err := hex.DecodeString(strings.TrimPrefix(s.CodeHash, "0x"))
	if err != nil || len(code) != 32 {
		return nil, errors.New("bad script code_hash")
	}
	ht, err := hashTypeToByte(s.HashType)
	if err != nil {
		return nil, err
	}
	args, err := hex.DecodeString(strings.TrimPrefix(s.Args, "0x"))
	if err != nil {
		return nil, errors.New("bad script args")
	}
	return molTable([][]byte{code, {ht}, molBytes(args)}), nil
}

func molOutPoint(op OutPoint) ([]byte, error) {
	h, err := hex.DecodeString(strings.TrimPrefix(op.TxHash, "0x"))
	if err != nil || len(h) != 32 {
		return nil, errors.New("bad outpoint tx_hash")
	}
	out := make([]byte, 36)
	copy(out[0:32], h)
	binary.LittleEndian.PutUint32(out[32:36], uint32(ParseHexUint64(op.Index)))
	return out, nil
}

func molRawTransaction(tx *Transaction) ([]byte, error) {
	var ver [4]byte
	binary.LittleEndian.PutUint32(ver[:], uint32(ParseHexUint64(tx.Version)))

	deps := make([][]byte, 0, len(tx.CellDeps))
	for _, d := range tx.CellDeps {
		op, err := molOutPoint(d.OutPoint)
		if err != nil {
			return nil, err
		}
		dt := byte(0)
		if d.DepType == "dep_group" {
			dt = 1
		}
		deps = append(deps, append(op, dt))
	}

	hdeps := make([][]byte, 0, len(tx.HeaderDeps))
	for _, h := range tx.HeaderDeps {
		b, err := hex.DecodeString(strings.TrimPrefix(h, "0x"))
		if err != nil || len(b) != 32 {
			return nil, errors.New("bad header dep")
		}
		hdeps = append(hdeps, b)
	}

	inputs := make([][]byte, 0, len(tx.Inputs))
	for _, in := range tx.Inputs {
		op, err := molOutPoint(in.PreviousOutput)
		if err != nil {
			return nil, err
		}
		buf := make([]byte, 8+36)
		binary.LittleEndian.PutUint64(buf[0:8], ParseHexUint64(in.Since))
		copy(buf[8:44], op)
		inputs = append(inputs, buf)
	}

	outputs := make([][]byte, 0, len(tx.Outputs))
	for _, o := range tx.Outputs {
		var capBuf [8]byte
		binary.LittleEndian.PutUint64(capBuf[:], ParseHexUint64(o.Capacity))
		lockMol, err := molScript(o.Lock)
		if err != nil {
			return nil, err
		}
		typeMol, err := molScript(o.Type)
		if err != nil {
			return nil, err
		}
		outputs = append(outputs, molTable([][]byte{capBuf[:], lockMol, typeMol}))
	}

	outData := make([][]byte, 0, len(tx.OutputsData))
	for _, od := range tx.OutputsData {
		b, err := hex.DecodeString(strings.TrimPrefix(od, "0x"))
		if err != nil {
			return nil, err
		}
		outData = append(outData, molBytes(b))
	}

	return molTable([][]byte{
		ver[:],
		molFixVec(deps),
		molFixVec(hdeps),
		molFixVec(inputs),
		molDynVec(outputs),
		molDynVec(outData),
	}), nil
}

func molWitnessArgs(lock []byte) []byte {
	// WitnessArgs { lock: BytesOpt, input_type: BytesOpt, output_type: BytesOpt }
	return molTable([][]byte{molBytes(lock), nil, nil})
}
