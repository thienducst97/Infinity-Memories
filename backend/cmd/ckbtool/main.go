package main

import (
	"context"
	"flag"
	"fmt"
	"os"

	"infinity_memories/backend/internal/ckb"
)

func main() {
	if len(os.Args) < 2 {
		fmt.Fprintln(os.Stderr, "usage: ckbtool keygen|addr|balance [-key data/anchor.key] [-addr ckt1...] [-rpc https://testnet.ckbapp.dev/]")
		os.Exit(2)
	}
	fs := flag.NewFlagSet(os.Args[1], flag.ExitOnError)
	rpcURL := fs.String("rpc", "https://testnet.ckbapp.dev/", "CKB Testnet RPC URL")
	keyFile := fs.String("key", "data/anchor.key", "Hex private key file")
	addrFlag := fs.String("addr", "", "CKB testnet address (ckt1...)")
	_ = fs.Parse(os.Args[2:])

	switch os.Args[1] {
	case "keygen":
		addr, err := ckb.GenerateKeyFile(*keyFile)
		if err != nil {
			fail(err)
		}
		fmt.Printf("Generated key: %s\nTestnet address: %s\n", *keyFile, addr)
		fmt.Printf("CKB Faucet:  %s\nSUSD Faucet: %s\n", ckb.CKBFaucetURL, ckb.SUSDFaucetURL)
	case "addr":
		a, err := ckb.NewAnchorer(*rpcURL, *keyFile)
		if err != nil {
			fail(err)
		}
		fmt.Println(a.Address)
	case "balance":
		target := *addrFlag
		if target == "" {
			a, err := ckb.NewAnchorer(*rpcURL, *keyFile)
			if err != nil {
				fail(err)
			}
			target = a.Address
		}
		_, lock, err := ckb.DecodeAddress(target)
		if err != nil {
			fail(err)
		}
		client := ckb.NewClient(*rpcURL)
		ctx := context.Background()
		ckbCap, err := client.GetCellsCapacity(ctx, lock)
		if err != nil {
			fail(err)
		}
		susdBal, err := client.GetSUSDBalance(ctx, lock)
		if err != nil {
			fail(err)
		}
		fmt.Printf("Address: %s\nCKB:     %.4f CKB\nSUSD:    %.4f SUSD\n",
			target,
			float64(ckbCap)/float64(ckb.ShannonPerCKB),
			float64(susdBal)/float64(ckb.ShannonPerCKB),
		)
	default:
		fail(fmt.Errorf("unknown subcommand %q", os.Args[1]))
	}
}

func fail(err error) {
	fmt.Fprintln(os.Stderr, "ckbtool:", err)
	os.Exit(1)
}
