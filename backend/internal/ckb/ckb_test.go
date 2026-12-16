package ckb

import (
	"encoding/hex"
	"testing"

	"github.com/decred/dcrd/dcrec/secp256k1/v4"
)

func TestCKBHashVector(t *testing.T) {
	got := Hash([]byte{})
	want := "44f4c69744d5f8c55d642062949dcae49bc4e7ef43d388c5a12f42b5633d163e"
	if hex.EncodeToString(got[:]) != want {
		t.Fatalf("ckbhash(\"\") = %x, want %s", got, want)
	}
}

func TestAddressRoundTrip(t *testing.T) {
	k, err := secp256k1.GeneratePrivateKey()
	if err != nil {
		t.Fatal(err)
	}
	lock := LockFromPrivKey(k)
	addr, err := EncodeAddress("ckt", lock)
	if err != nil {
		t.Fatal(err)
	}
	hrp, decoded, err := DecodeAddress(addr)
	if err != nil {
		t.Fatalf("decode %s: %v", addr, err)
	}
	if hrp != "ckt" || !decoded.Equal(lock) {
		t.Fatalf("roundtrip mismatch: hrp=%s got=%+v want=%+v", hrp, decoded, lock)
	}
}

func TestXUDTAmountDecode(t *testing.T) {
	// 10 SUSD = 1_000_000_000 base units = 0x3b9aca00 -> little endian 00ca9a3b00000000...
	raw := EncodeXUDTAmount(10_00000000)
	amt, err := DecodeXUDTAmount("0x" + hex.EncodeToString(raw))
	if err != nil {
		t.Fatal(err)
	}
	if amt.Uint64() != 10_00000000 {
		t.Fatalf("got %d, want 1000000000", amt.Uint64())
	}
}
