package ckb

import (
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
)

const (
	Secp256k1CodeHash = "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8"
	bech32Charset     = "qpzry9x8gf2tvdw0s3jn54khce6mua7l"
	bech32Const       = 1
	bech32mConst      = 0x2bc830a3
)

type Script struct {
	CodeHash string `json:"code_hash"`
	HashType string `json:"hash_type"`
	Args     string `json:"args"`
}

func (s *Script) Equal(o *Script) bool {
	if s == nil || o == nil {
		return s == o
	}
	return strings.EqualFold(s.CodeHash, o.CodeHash) &&
		strings.EqualFold(s.HashType, o.HashType) &&
		strings.EqualFold(s.Args, o.Args)
}

func hashTypeToByte(ht string) (byte, error) {
	switch strings.ToLower(ht) {
	case "data":
		return 0, nil
	case "type":
		return 1, nil
	case "data1":
		return 2, nil
	case "data2":
		return 4, nil
	default:
		return 0, fmt.Errorf("unknown hash_type %q", ht)
	}
}

func byteToHashType(b byte) (string, error) {
	switch b {
	case 0:
		return "data", nil
	case 1:
		return "type", nil
	case 2:
		return "data1", nil
	case 4:
		return "data2", nil
	default:
		return "", fmt.Errorf("unknown hash_type byte %d", b)
	}
}

// EncodeAddress encodes a CKB lock script as a CKB2021 full Bech32m address (hrp = "ckt" for testnet).
func EncodeAddress(hrp string, s *Script) (string, error) {
	code, err := hex.DecodeString(strings.TrimPrefix(s.CodeHash, "0x"))
	if err != nil || len(code) != 32 {
		return "", errors.New("invalid code_hash")
	}
	ht, err := hashTypeToByte(s.HashType)
	if err != nil {
		return "", err
	}
	args, err := hex.DecodeString(strings.TrimPrefix(s.Args, "0x"))
	if err != nil {
		return "", errors.New("invalid args")
	}
	payload := make([]byte, 0, 1+32+1+len(args))
	payload = append(payload, 0x00) // CKB2021 full format
	payload = append(payload, code...)
	payload = append(payload, ht)
	payload = append(payload, args...)

	fiveBit, err := convertBits(payload, 8, 5, true)
	if err != nil {
		return "", err
	}
	return bech32Encode(hrp, fiveBit, bech32mConst), nil
}

// DecodeAddress decodes a CKB testnet ("ckt1...") or mainnet ("ckb1...") address (both CKB2021 full Bech32m and legacy short Bech32).
func DecodeAddress(addr string) (hrp string, script *Script, err error) {
	hrp, data5, spec, err := bech32Decode(addr)
	if err != nil {
		return "", nil, err
	}
	if hrp != "ckt" && hrp != "ckb" {
		return "", nil, fmt.Errorf("unsupported CKB hrp %q", hrp)
	}
	payload, err := convertBits(data5, 5, 8, false)
	if err != nil || len(payload) < 2 {
		return "", nil, errors.New("invalid CKB address payload")
	}
	switch payload[0] {
	case 0x00: // CKB2021 full format (Bech32m)
		if spec != bech32mConst {
			return "", nil, errors.New("full CKB2021 address must use bech32m")
		}
		if len(payload) < 34 {
			return "", nil, errors.New("full CKB address too short")
		}
		ht, err := byteToHashType(payload[33])
		if err != nil {
			return "", nil, err
		}
		return hrp, &Script{
			CodeHash: "0x" + hex.EncodeToString(payload[1:33]),
			HashType: ht,
			Args:     "0x" + hex.EncodeToString(payload[34:]),
		}, nil
	case 0x01: // Legacy short format (Bech32)
		if len(payload) != 22 || payload[1] != 0x00 {
			return "", nil, errors.New("unsupported legacy short CKB address format")
		}
		return hrp, &Script{
			CodeHash: Secp256k1CodeHash,
			HashType: "type",
			Args:     "0x" + hex.EncodeToString(payload[2:22]),
		}, nil
	default:
		return "", nil, fmt.Errorf("unsupported CKB address format byte 0x%02x", payload[0])
	}
}

func polymod(values []byte) uint32 {
	gen := [5]uint32{0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3}
	chk := uint32(1)
	for _, v := range values {
		b := chk >> 25
		chk = ((chk & 0x1ffffff) << 5) ^ uint32(v)
		for i := 0; i < 5; i++ {
			if (b>>uint(i))&1 == 1 {
				chk ^= gen[i]
			}
		}
	}
	return chk
}

func hrpExpand(hrp string) []byte {
	out := make([]byte, 0, len(hrp)*2+1)
	for i := 0; i < len(hrp); i++ {
		out = append(out, hrp[i]>>5)
	}
	out = append(out, 0)
	for i := 0; i < len(hrp); i++ {
		out = append(out, hrp[i]&31)
	}
	return out
}

func bech32Encode(hrp string, data []byte, specConst uint32) string {
	vals := append(hrpExpand(hrp), data...)
	vals = append(vals, 0, 0, 0, 0, 0, 0)
	mod := polymod(vals) ^ specConst
	var sb strings.Builder
	sb.WriteString(hrp)
	sb.WriteByte('1')
	for _, d := range data {
		sb.WriteByte(bech32Charset[d])
	}
	for i := 0; i < 6; i++ {
		sb.WriteByte(bech32Charset[(mod>>uint(5*(5-i)))&31])
	}
	return sb.String()
}

func bech32Decode(s string) (string, []byte, uint32, error) {
	s = strings.TrimSpace(s)
	lower := strings.ToLower(s)
	if s != lower && s != strings.ToUpper(s) {
		return "", nil, 0, errors.New("mixed case bech32")
	}
	s = lower
	pos := strings.LastIndexByte(s, '1')
	if pos < 1 || pos+7 > len(s) {
		return "", nil, 0, errors.New("invalid bech32 separator")
	}
	hrp := s[:pos]
	data := make([]byte, len(s)-pos-1)
	for i, ch := range s[pos+1:] {
		idx := strings.IndexRune(bech32Charset, ch)
		if idx < 0 {
			return "", nil, 0, fmt.Errorf("invalid bech32 char %q", ch)
		}
		data[i] = byte(idx)
	}
	chk := polymod(append(hrpExpand(hrp), data...))
	if chk != bech32Const && chk != bech32mConst {
		return "", nil, 0, errors.New("invalid bech32 checksum")
	}
	return hrp, data[:len(data)-6], chk, nil
}

func convertBits(data []byte, fromBits, toBits uint, pad bool) ([]byte, error) {
	acc := uint32(0)
	bits := uint(0)
	maxv := uint32((1 << toBits) - 1)
	var out []byte
	for _, v := range data {
		acc = (acc << fromBits) | uint32(v)
		bits += fromBits
		for bits >= toBits {
			bits -= toBits
			out = append(out, byte((acc>>bits)&maxv))
		}
	}
	if pad {
		if bits > 0 {
			out = append(out, byte((acc<<(toBits-bits))&maxv))
		}
	} else if bits >= fromBits || ((acc<<(toBits-bits))&maxv) != 0 {
		return nil, errors.New("invalid bit padding")
	}
	return out, nil
}
