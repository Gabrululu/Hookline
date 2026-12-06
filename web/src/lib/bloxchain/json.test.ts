// @vitest-environment node
import { describe, expect, it } from "vitest";
import { fromJson, toJson } from "./json";

describe("bigint JSON", () => {
  it("survives the /api/banker/review round trip (server tags, client revives)", () => {
    const typedData = {
      domain: { chainId: 11155111n, name: "Bloxchain" },
      message: { txId: 3n, deadline: 1796621196n, nested: [{ value: 0n }], note: "ok" },
    };
    // What handleReviewPrepare sends, as the client receives it after res.json().
    const wire = JSON.parse(JSON.stringify({ typedData: JSON.parse(toJson(typedData)) })) as {
      typedData: unknown;
    };
    expect(fromJson(JSON.stringify(wire.typedData))).toEqual(typedData);
  });
});
