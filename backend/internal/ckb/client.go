package ckb

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"net/http"
	"strconv"
	"strings"
	"sync/atomic"
	"time"
)

const (
	ShannonPerCKB      = 100_000_000 // 8 decimals
	MinCKBCellShannons = 61 * ShannonPerCKB
	SUSDDecimals       = 8
	SUSDFaucetURL      = "https://susd.truthixify.dev/"
	CKBFaucetURL       = "https://faucet.nervos.org/"
)

// SUSDTestnet is Sapa USD (xUDT, 8 decimals) on CKB Testnet — exact script from keepwood.
var SUSDTestnet = &Script{
	CodeHash: "0x25c29dc317811a6f6f3985a7a9ebc4838bd388d19d0feeecf0bcd60f6c0975bb",
	HashType: "type",
	Args:     "0x6ff0537e5c2510e58ecf8c82766d42e8ff281c993a90189b85178ba6ee19cdc000000000",
}

// SUSDCellDepTypeID is the type_id script used to resolve SUSD xUDT code cell dep on CKB Testnet.
var SUSDCellDepTypeID = &Script{
	CodeHash: "0x00000000000000000000000000000000000000000000000000545950455f4944",
	HashType: "type",
	Args:     "0x44ec8b96663e06cc94c8c468a4d46d7d9af69eaf418f6390c9f11bb763dda0ae",
}

type Client struct {
	RPCURL string
	http   *http.Client
	id     atomic.Int64
}

func NewClient(rpcURL string) *Client {
	if strings.TrimSpace(rpcURL) == "" {
		rpcURL = "https://testnet.ckbapp.dev/"
	}
	return &Client{
		RPCURL: rpcURL,
		http:   &http.Client{Timeout: 30 * time.Second},
	}
}

func (c *Client) Call(ctx context.Context, method string, params any, out any) error {
	payload := map[string]any{
		"jsonrpc": "2.0",
		"id":      c.id.Add(1),
		"method":  method,
		"params":  params,
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.RPCURL, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.http.Do(req)
	if err != nil {
		return fmt.Errorf("ckb rpc %s: %w", method, err)
	}
	defer resp.Body.Close()

	var rpcResp struct {
		Result json.RawMessage `json:"result"`
		Error  *struct {
			Code    int    `json:"code"`
			Message string `json:"message"`
		} `json:"error"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&rpcResp); err != nil {
		return fmt.Errorf("ckb rpc %s decode: %w", method, err)
	}
	if rpcResp.Error != nil {
		return fmt.Errorf("ckb rpc %s (%d): %s", method, rpcResp.Error.Code, rpcResp.Error.Message)
	}
	if out != nil && len(rpcResp.Result) > 0 && string(rpcResp.Result) != "null" {
		return json.Unmarshal(rpcResp.Result, out)
	}
	return nil
}

type OutPoint struct {
	TxHash string `json:"tx_hash"`
	Index  string `json:"index"`
}

type CellDep struct {
	OutPoint OutPoint `json:"out_point"`
	DepType  string   `json:"dep_type"`
}

type CellInput struct {
	PreviousOutput OutPoint `json:"previous_output"`
	Since          string   `json:"since"`
}

type CellOutput struct {
	Capacity string  `json:"capacity"`
	Lock     *Script `json:"lock"`
	Type     *Script `json:"type,omitempty"`
}

type Transaction struct {
	Version     string       `json:"version"`
	CellDeps    []CellDep    `json:"cell_deps"`
	HeaderDeps  []string     `json:"header_deps"`
	Inputs      []CellInput  `json:"inputs"`
	Outputs     []CellOutput `json:"outputs"`
	OutputsData []string     `json:"outputs_data"`
	Witnesses   []string     `json:"witnesses"`
}

type TransactionWithStatus struct {
	Transaction *Transaction `json:"transaction"`
	TxStatus    *struct {
		Status    string `json:"status"`
		BlockHash string `json:"block_hash"`
	} `json:"tx_status"`
}

type LiveCell struct {
	OutPoint   OutPoint   `json:"out_point"`
	Output     CellOutput `json:"output"`
	OutputData string     `json:"output_data"`
}

func (c *Client) GetTransaction(ctx context.Context, txHash string) (*TransactionWithStatus, error) {
	var res TransactionWithStatus
	if err := c.Call(ctx, "get_transaction", []any{txHash}, &res); err != nil {
		return nil, err
	}
	return &res, nil
}

func (c *Client) GetCellsCapacity(ctx context.Context, lock *Script) (uint64, error) {
	searchKey := map[string]any{
		"script":             lock,
		"script_type":        "lock",
		"script_search_mode": "exact",
	}
	var res struct {
		Capacity string `json:"capacity"`
	}
	if err := c.Call(ctx, "get_cells_capacity", []any{searchKey}, &res); err != nil {
		return 0, err
	}
	return ParseHexUint64(res.Capacity), nil
}

func (c *Client) GetCells(ctx context.Context, lock *Script, filterType *Script, limit uint32) ([]LiveCell, error) {
	searchKey := map[string]any{
		"script":             lock,
		"script_type":        "lock",
		"script_search_mode": "exact",
		"with_data":          true,
	}
	if filterType != nil {
		searchKey["filter"] = map[string]any{"script": filterType}
	}
	var res struct {
		Objects []LiveCell `json:"objects"`
	}
	if err := c.Call(ctx, "get_cells", []any{searchKey, "asc", HexUint64(uint64(limit))}, &res); err != nil {
		return nil, err
	}
	return res.Objects, nil
}

func (c *Client) GetSUSDBalance(ctx context.Context, lock *Script) (uint64, error) {
	cells, err := c.GetCells(ctx, lock, SUSDTestnet, 200)
	if err != nil {
		return 0, err
	}
	total := new(big.Int)
	for _, cell := range cells {
		amt, err := DecodeXUDTAmount(cell.OutputData)
		if err == nil {
			total.Add(total, amt)
		}
	}
	if !total.IsUint64() {
		return ^uint64(0), nil
	}
	return total.Uint64(), nil
}

func (c *Client) SendTransaction(ctx context.Context, tx *Transaction) (string, error) {
	var txHash string
	if err := c.Call(ctx, "send_transaction", []any{tx, "passthrough"}, &txHash); err != nil {
		return "", err
	}
	return txHash, nil
}

// DecodeXUDTAmount decodes the first 16 bytes of CKB xUDT cell data as unsigned 128-bit little-endian integer.
func DecodeXUDTAmount(hexData string) (*big.Int, error) {
	clean := strings.TrimPrefix(strings.TrimSpace(hexData), "0x")
	raw, err := hex.DecodeString(clean)
	if err != nil {
		return nil, err
	}
	if len(raw) < 16 {
		return nil, errors.New("xUDT data shorter than 16 bytes")
	}
	// Reverse 16 bytes from little-endian to big-endian for big.Int.SetBytes
	be := make([]byte, 16)
	for i := 0; i < 16; i++ {
		be[15-i] = raw[i]
	}
	return new(big.Int).SetBytes(be), nil
}

type VerifyPaymentResult struct {
	Found          bool
	TxStatus       string // pending, proposed, committed, rejected, unknown
	Committed      bool
	ReceivedBase   uint64
	MeetsExpected  bool
	ErrorReason    string
}

// VerifyPayment reads a transaction directly from CKB Testnet RPC and verifies that
// outputs locked to treasuryAddr deliver at least expectedBase units of asset ("CKB" or "SUSD").
func (c *Client) VerifyPayment(ctx context.Context, txHash, treasuryAddr, asset string, expectedBase uint64) (*VerifyPaymentResult, error) {
	_, treasuryLock, err := DecodeAddress(treasuryAddr)
	if err != nil {
		return nil, fmt.Errorf("invalid treasury address: %w", err)
	}
	res, err := c.GetTransaction(ctx, txHash)
	if err != nil {
		return nil, err
	}
	if res == nil || res.Transaction == nil || res.TxStatus == nil {
		return &VerifyPaymentResult{Found: false, TxStatus: "unknown", ErrorReason: "Transaction not found on CKB Testnet yet"}, nil
	}

	status := res.TxStatus.Status
	out := &VerifyPaymentResult{
		Found:     true,
		TxStatus:  status,
		Committed: status == "committed",
	}

	tx := res.Transaction
	switch strings.ToUpper(asset) {
	case "CKB":
		var sum uint64
		for _, o := range tx.Outputs {
			if o.Lock != nil && o.Lock.Equal(treasuryLock) && o.Type == nil {
				sum += ParseHexUint64(o.Capacity)
			}
		}
		out.ReceivedBase = sum
	case "SUSD":
		total := new(big.Int)
		for idx, o := range tx.Outputs {
			if o.Lock != nil && o.Lock.Equal(treasuryLock) && o.Type != nil && o.Type.Equal(SUSDTestnet) {
				if idx < len(tx.OutputsData) {
					if amt, err := DecodeXUDTAmount(tx.OutputsData[idx]); err == nil {
						total.Add(total, amt)
					}
				}
			}
		}
		if total.IsUint64() {
			out.ReceivedBase = total.Uint64()
		} else {
			out.ReceivedBase = ^uint64(0)
		}
	default:
		return nil, fmt.Errorf("unsupported asset %q", asset)
	}

	out.MeetsExpected = out.ReceivedBase >= expectedBase
	if !out.MeetsExpected {
		out.ErrorReason = fmt.Sprintf("Received amount (%d) is below the required amount (%d)", out.ReceivedBase, expectedBase)
	}
	return out, nil
}

type VerifySplitPaymentResult struct {
	Found                bool
	TxStatus             string
	Committed            bool
	ReceivedCreatorBase  uint64
	ReceivedPlatformBase uint64
	MeetsExpected        bool
	ErrorReason          string
}

// VerifySplitPayment verifies a single atomic CKB Testnet transaction that splits payment
// between creatorAddr (creator share) and treasuryAddr (platform fee) in CKB or SUSD.
func (c *Client) VerifySplitPayment(
	ctx context.Context,
	txHash, creatorAddr, treasuryAddr, asset string,
	expectedCreatorBase, expectedPlatformBase uint64,
) (*VerifySplitPaymentResult, error) {
	_, creatorLock, err := DecodeAddress(creatorAddr)
	if err != nil {
		return nil, fmt.Errorf("invalid creator address: %w", err)
	}
	_, treasuryLock, err := DecodeAddress(treasuryAddr)
	if err != nil {
		return nil, fmt.Errorf("invalid treasury address: %w", err)
	}
	res, err := c.GetTransaction(ctx, txHash)
	if err != nil {
		return nil, err
	}
	if res == nil || res.Transaction == nil || res.TxStatus == nil {
		return &VerifySplitPaymentResult{Found: false, TxStatus: "unknown", ErrorReason: "Transaction not found on CKB Testnet yet"}, nil
	}

	status := res.TxStatus.Status
	out := &VerifySplitPaymentResult{
		Found:     true,
		TxStatus:  status,
		Committed: status == "committed",
	}

	tx := res.Transaction
	sameWallet := creatorLock.Equal(treasuryLock)

	sumForLock := func(lock *Script) (uint64, error) {
		switch strings.ToUpper(asset) {
		case "CKB":
			var sum uint64
			for _, o := range tx.Outputs {
				if o.Lock != nil && o.Lock.Equal(lock) && o.Type == nil {
					sum += ParseHexUint64(o.Capacity)
				}
			}
			return sum, nil
		case "SUSD":
			total := new(big.Int)
			for idx, o := range tx.Outputs {
				if o.Lock != nil && o.Lock.Equal(lock) && o.Type != nil && o.Type.Equal(SUSDTestnet) {
					if idx < len(tx.OutputsData) {
						if amt, err := DecodeXUDTAmount(tx.OutputsData[idx]); err == nil {
							total.Add(total, amt)
						}
					}
				}
			}
			if total.IsUint64() {
				return total.Uint64(), nil
			}
			return ^uint64(0), nil
		default:
			return 0, fmt.Errorf("unsupported asset %q", asset)
		}
	}

	if sameWallet {
		combined, err := sumForLock(treasuryLock)
		if err != nil {
			return nil, err
		}
		need := expectedCreatorBase + expectedPlatformBase
		out.ReceivedCreatorBase = expectedCreatorBase
		out.ReceivedPlatformBase = expectedPlatformBase
		if combined < need {
			out.ReceivedCreatorBase = 0
			out.ReceivedPlatformBase = combined
			out.MeetsExpected = false
			out.ErrorReason = fmt.Sprintf("Combined amount (%d) is below required total (%d)", combined, need)
			return out, nil
		}
		out.MeetsExpected = true
		return out, nil
	}

	creatorGot, err := sumForLock(creatorLock)
	if err != nil {
		return nil, err
	}
	platformGot, err := sumForLock(treasuryLock)
	if err != nil {
		return nil, err
	}
	out.ReceivedCreatorBase = creatorGot
	out.ReceivedPlatformBase = platformGot
	out.MeetsExpected = creatorGot >= expectedCreatorBase && platformGot >= expectedPlatformBase
	if !out.MeetsExpected {
		out.ErrorReason = fmt.Sprintf(
			"Split mismatch: creator received %d (need %d), platform received %d (need %d)",
			creatorGot, expectedCreatorBase, platformGot, expectedPlatformBase,
		)
	}
	return out, nil
}

func HexUint64(v uint64) string {
	return "0x" + strconv.FormatUint(v, 16)
}

func ParseHexUint64(s string) uint64 {
	v, _ := strconv.ParseUint(strings.TrimPrefix(strings.TrimSpace(s), "0x"), 16, 64)
	return v
}

func EncodeXUDTAmount(v uint64) []byte {
	b := make([]byte, 16)
	binary.LittleEndian.PutUint64(b[0:8], v)
	return b
}
