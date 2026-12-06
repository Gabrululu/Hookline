// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

// The server-function wrapper is irrelevant here; keep the module importable under plain Node.
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({ handler: (fn: unknown) => fn }),
}));
vi.mock("@tanstack/react-start/server", () => ({ getCookie: vi.fn(), getRequestHeader: vi.fn() }));

const { pickLang, translateError } = await import("./index");
const { en, es } = await import("./messages");

/** Every leaf path of a messages object, with the kind of value found there. */
function shape(o: unknown, path = ""): string[] {
  if (Array.isArray(o))
    return [`${path}[${o.length}]`, ...o.flatMap((x, i) => shape(x, `${path}.${i}`))];
  if (o && typeof o === "object")
    return Object.entries(o).flatMap(([k, v]) => shape(v, path ? `${path}.${k}` : k));
  return [`${path}:${typeof o}`];
}

describe("language choice", () => {
  it("prefers the cookie, then the browser's first language, then English", () => {
    expect(pickLang("es", "en-US")).toBe("es");
    expect(pickLang("en", "es-PE,es")).toBe("en");
    expect(pickLang(undefined, "es-MX,es;q=0.9,en;q=0.8")).toBe("es");
    expect(pickLang(undefined, "en-GB,es;q=0.5")).toBe("en");
    expect(pickLang("fr", undefined)).toBe("en");
  });
});

describe("messages", () => {
  it("has the same keys, list lengths and value kinds in English and Spanish", () => {
    expect(shape(es)).toEqual(shape(en));
  });
});

describe("translateError", () => {
  it("translates known errors and keeps unknown ones", () => {
    expect(translateError(new Error("User rejected the request."), es)).toBe(es.errors.rejected);
    expect(translateError(new Error("pumpkin.hookline.eth is already taken"), es)).toBe(
      es.errors.nameTaken("pumpkin.hookline.eth"),
    );
    expect(translateError(new Error("Something odd"), es)).toBe("Something odd");
  });

  it("adds the send-it-again note to a paid attempt the banker did not answer", () => {
    const e = Object.assign(new Error("The banker is busy; send the same attempt again"), {
      paidTx: `0x${"ab".repeat(32)}`,
    });
    expect(translateError(e, es)).toBe(`${es.errors.bankerBusy} ${es.chat.paidNote("0xabababab")}`);
  });
});
