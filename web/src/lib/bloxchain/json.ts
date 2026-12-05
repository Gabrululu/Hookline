/** JSON that keeps bigints (meta-transactions and EIP-712 messages are full of uint256). */
type Tagged = { $bigint: string };
const isTagged = (x: unknown): x is Tagged =>
  !!x &&
  typeof x === "object" &&
  Object.keys(x).length === 1 &&
  typeof (x as Tagged).$bigint === "string";

export const toJson = (value: unknown): string =>
  JSON.stringify(value, (_k, x: unknown) =>
    typeof x === "bigint" ? { $bigint: x.toString() } : x,
  );

export const fromJson = <T>(text: string): T =>
  JSON.parse(text, (_k, x: unknown) => (isTagged(x) ? BigInt(x.$bigint) : x)) as T;
