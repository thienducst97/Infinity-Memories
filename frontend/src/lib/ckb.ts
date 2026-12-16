import { ccc } from "@ckb-ccc/core";

export const ANCHOR_MAGIC_HEX = "494e464d"; // ASCII "INFM"

// Sapa USD (SUSD) xUDT on CKB Testnet — exact script parameters matching backend & keepwood
export const SUSD_TYPE_SCRIPT_LIKE = {
  codeHash: "0x25c29dc317811a6f6f3985a7a9ebc4838bd388d19d0feeecf0bcd60f6c0975bb",
  hashType: "type" as const,
  args: "0x6ff0537e5c2510e58ecf8c82766d42e8ff281c993a90189b85178ba6ee19cdc000000000",
};

export const SUSD_CELL_DEP_TYPE_ID = {
  codeHash: "0x00000000000000000000000000000000000000000000000000545950455f4944",
  hashType: "type" as const,
  args: "0x44ec8b96663e06cc94c8c468a4d46d7d9af69eaf418f6390c9f11bb763dda0ae",
};

let publicClient: ccc.ClientPublicTestnet | null = null;
export function getPublicTestnetClient(): ccc.ClientPublicTestnet {
  if (!publicClient) {
    publicClient = new ccc.ClientPublicTestnet();
  }
  return publicClient;
}

export function encodeUint128LEHex(amount: bigint): `0x${string}` {
  const bytes = new Uint8Array(16);
  let v = amount;
  for (let i = 0; i < 16; i++) {
    bytes[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return ("0x" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")) as `0x${string}`;
}

export async function getWalletSUSDBalance(signer: ccc.Signer): Promise<bigint> {
  const client = signer.client;
  const { script: lock } = await signer.getRecommendedAddressObj();
  let total = 0n;
  for await (const cell of client.findCellsByLock(lock, SUSD_TYPE_SCRIPT_LIKE, true)) {
    const raw = cell.outputData.replace(/^0x/, "");
    if (raw.length >= 32) {
      let val = 0n;
      for (let i = 15; i >= 0; i--) {
        val = (val << 8n) | BigInt(parseInt(raw.slice(i * 2, i * 2 + 2), 16));
      }
      total += val;
    }
  }
  return total;
}

export async function sendCKBPayment(signer: ccc.Signer, toAddress: string, shannons: bigint): Promise<string> {
  return sendSplitCKBPayment(signer, [{ address: toAddress, shannons }]);
}

export async function sendSplitCKBPayment(
  signer: ccc.Signer,
  recipients: { address: string; shannons: bigint }[]
): Promise<string> {
  const outputs: ccc.CellOutputLike[] = [];
  const outputsData: `0x${string}`[] = [];
  for (const r of recipients) {
    if (r.shannons <= 0n) continue;
    const { script: toLock } = await ccc.Address.fromString(r.address, signer.client);
    outputs.push({ lock: toLock, capacity: r.shannons });
    outputsData.push("0x");
  }
  const tx = ccc.Transaction.from({ outputs, outputsData });
  await tx.completeInputsByCapacity(signer);
  await tx.completeFeeBy(signer, 1500);
  return await signer.sendTransaction(tx);
}

export async function sendSUSDPayment(signer: ccc.Signer, toAddress: string, amountBase: bigint): Promise<string> {
  return sendSplitSUSDPayment(signer, [{ address: toAddress, amountBase }]);
}

export async function sendSplitSUSDPayment(
  signer: ccc.Signer,
  recipients: { address: string; amountBase: bigint }[]
): Promise<string> {
  const client = signer.client;

  // Locate live xUDT code cell via its Type ID so the tx has the exact cell dep on testnet
  const cellDeps: ccc.CellDepLike[] = [];
  for await (const depCell of client.findCells({ script: SUSD_CELL_DEP_TYPE_ID, scriptType: "type", scriptSearchMode: "exact" })) {
    cellDeps.push({ outPoint: depCell.outPoint, depType: "code" });
    break;
  }

  const outputs: ccc.CellOutputLike[] = [];
  const outputsData: `0x${string}`[] = [];
  for (const r of recipients) {
    if (r.amountBase <= 0n) continue;
    const { script: toLock } = await ccc.Address.fromString(r.address, client);
    outputs.push({ lock: toLock, type: SUSD_TYPE_SCRIPT_LIKE });
    outputsData.push(encodeUint128LEHex(r.amountBase));
  }

  const tx = ccc.Transaction.from({ cellDeps, outputs, outputsData });

  await tx.completeInputsByUdt(signer, SUSD_TYPE_SCRIPT_LIKE);
  const balanceDiff =
    (await tx.getInputsUdtBalance(client, SUSD_TYPE_SCRIPT_LIKE)) -
    tx.getOutputsUdtBalance(SUSD_TYPE_SCRIPT_LIKE);

  if (balanceDiff > 0n) {
    const { script: changeLock } = await signer.getRecommendedAddressObj();
    tx.addOutput(
      { lock: changeLock, type: SUSD_TYPE_SCRIPT_LIKE },
      encodeUint128LEHex(balanceDiff)
    );
  }
  await tx.completeInputsByCapacity(signer);
  await tx.completeFeeBy(signer, 1500);
  return await signer.sendTransaction(tx);
}

export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

// Independent browser verification directly against CKB public testnet RPC (zero server trust)
export async function verifyAnchorIndependent(
  expectedSha256: string,
  txHash: string
): Promise<{ txFound: boolean; status: string; match: boolean }> {
  const client = getPublicTestnetClient();
  const res = await client.getTransaction(txHash);
  if (!res) return { txFound: false, status: "not_found", match: false };
  const want = ("0x" + ANCHOR_MAGIC_HEX + expectedSha256.replace(/^0x/, "")).toLowerCase();
  const found = res.transaction.outputsData.some((d) => d.toLowerCase() === want);
  return {
    txFound: true,
    status: String(res.status),
    match: found && String(res.status) === "committed",
  };
}
