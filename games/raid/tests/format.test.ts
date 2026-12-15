import { describe, expect, it } from "vitest";
import { bytesToCode, codeToBytes, decodeSave, encodeSave, HEADER_SIZE, SaveFormatError } from "../src/save/format";

const ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const data = { hello: "Mumpitz", n: 42, list: [1, 2, 3] };

async function sample() {
  return encodeSave({ schemaVersion: 1, profileId: ID, playtimeSec: 1234, data, savedAt: 1_700_000_000_000 });
}

describe("save format", () => {
  it("round-trips", async () => {
    const d = await decodeSave(await sample());
    expect(d.data).toEqual(data);
    expect(d.profileId).toBe(ID);
    expect(d.playtimeSec).toBe(1234);
    expect(d.savedAt).toBe(1_700_000_000_000);
  });

  it("is not readable as plain text", async () => {
    const text = new TextDecoder("latin1").decode(await sample());
    expect(text).not.toContain("Mumpitz");
  });

  it("rejects any flipped byte in header or payload", async () => {
    const good = await sample();
    // Every header byte except the reserved one, plus a spread of payload bytes.
    const positions = [...Array(HEADER_SIZE).keys()].filter((i) => i !== 9);
    for (let i = HEADER_SIZE; i < good.length; i += 7) positions.push(i);
    positions.push(good.length - 1);
    for (const pos of positions) {
      const bad = good.slice();
      bad[pos] ^= 0x01;
      await expect(decodeSave(bad), `byte ${pos}`).rejects.toBeInstanceOf(SaveFormatError);
    }
  });

  it("rejects truncated and extended files", async () => {
    const good = await sample();
    await expect(decodeSave(good.slice(0, good.length - 1))).rejects.toMatchObject({ reason: "truncated" });
    const longer = new Uint8Array(good.length + 1);
    longer.set(good);
    await expect(decodeSave(longer)).rejects.toMatchObject({ reason: "truncated" });
    await expect(decodeSave(good.slice(0, 10))).rejects.toMatchObject({ reason: "truncated" });
  });

  it("rejects foreign files", async () => {
    await expect(decodeSave(new TextEncoder().encode("x".repeat(80)))).rejects.toMatchObject({ reason: "magic" });
  });

  it("rejects a payload copied under another header", async () => {
    const a = await sample();
    const b = await encodeSave({ schemaVersion: 1, profileId: ID, playtimeSec: 99999, data: { gold: 1e9 } });
    const mixed = new Uint8Array(HEADER_SIZE + (b.length - HEADER_SIZE));
    mixed.set(a.subarray(0, HEADER_SIZE));
    mixed.set(b.subarray(HEADER_SIZE), HEADER_SIZE);
    new DataView(mixed.buffer).setUint32(50, b.length - HEADER_SIZE, true);
    await expect(decodeSave(mixed)).rejects.toMatchObject({ reason: "tampered" });
  });

  it("survives the save code round trip, with whitespace", async () => {
    const good = await sample();
    const code = bytesToCode(good);
    expect(code.startsWith("MUMPITZ1:")).toBe(true);
    const spaced = code.replace(/\n/g, "\n  \r\n");
    expect(Array.from(codeToBytes(spaced))).toEqual(Array.from(good));
  });

  it("rejects a mangled code", async () => {
    const code = bytesToCode(await sample());
    // Swap a character well before the end; the last one may only carry padding bits.
    const c = code.at(-5)!;
    const bad = code.slice(0, -5) + (c === "A" ? "B" : "A") + code.slice(-4);
    await expect(decodeSave(codeToBytes(bad))).rejects.toBeInstanceOf(SaveFormatError);
    expect(() => codeToBytes("hallo")).toThrow(SaveFormatError);
  });
});
