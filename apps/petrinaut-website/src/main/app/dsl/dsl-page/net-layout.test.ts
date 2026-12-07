import { describe, expect, it, vi } from "vitest";

import { analyzeDsl } from "@hashintel/petrinaut-core/dsl";

import { createNetLayout, replaceNet, structureKeyOf } from "./net-layout";

import type { SDCPN } from "@hashintel/petrinaut-core";

const netOf = (text: string): SDCPN => {
  const { net } = analyzeDsl(text);
  if (net === null) {
    throw new Error("The text does not read.");
  }
  return net;
};

const moving = netOf(
  "place A\nplace B\ntransition Move {\n  A -> B\n  rate 1\n}\n",
);
const faster = netOf(
  "place A\nplace B\ntransition Move {\n  A -> B\n  rate 2\n}\n",
);
const reversed = netOf(
  "place A\nplace B\ntransition Move {\n  B -> A\n  rate 1\n}\n",
);

describe("structureKeyOf", () => {
  it("is the same for two nets with the same nodes and arcs", () => {
    expect(structureKeyOf(faster)).toBe(structureKeyOf(moving));
  });

  it("differs once an arc moves", () => {
    expect(structureKeyOf(reversed)).not.toBe(structureKeyOf(moving));
  });
});

describe("createNetLayout", () => {
  const positions = {
    A: { x: 10, y: 20 },
    B: { x: 300, y: 20 },
    Move: { x: 150, y: 20 },
  };

  it("gives every node its position", async () => {
    const layOut = createNetLayout(() => Promise.resolve(positions));
    const laidOut = await layOut(moving);

    expect(laidOut.places.map(({ id, x, y }) => ({ id, x, y }))).toEqual([
      { id: "A", x: 10, y: 20 },
      { id: "B", x: 300, y: 20 },
    ]);
    expect(laidOut.transitions[0]).toMatchObject({ id: "Move", x: 150, y: 20 });
  });

  it("lays out again only when a node or an arc changed", async () => {
    const layout = vi.fn(() => Promise.resolve(positions));
    const layOut = createNetLayout(layout);

    await layOut(moving);
    const second = await layOut(faster);
    expect(layout).toHaveBeenCalledTimes(1);
    expect(second.transitions[0]).toMatchObject({
      lambdaCode: "return 2;",
      x: 150,
    });

    await layOut(reversed);
    expect(layout).toHaveBeenCalledTimes(2);
  });
});

describe("replaceNet", () => {
  it("leaves the draft holding the next net and nothing else", () => {
    const draft: SDCPN = { ...moving, metrics: [] };
    replaceNet(draft, reversed);

    expect(draft).toEqual(reversed);
    expect("metrics" in draft).toBe(false);
  });
});
