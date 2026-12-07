import { describe, expect, it } from "vitest";

import { checkDefinition } from "../diagnostics";
import { compilePetrinautModel } from "../simulation/compiled-model";
import { analyzeDsl } from "./analyze";
import { completeDsl } from "./complete";
import { dslExamples } from "./examples";

/** The diagnostics of `text`, each as its message and the text it points at. */
const problems = (text: string) =>
  analyzeDsl(text).diagnostics.map(({ from, to, message }) => ({
    at: text.slice(from, to),
    message,
  }));

/** The labels offered where `|` stands in `marked`. */
const offered = (marked: string): string[] => {
  const offset = marked.indexOf("|");
  const text = marked.replace("|", "");
  return completeDsl(text, offset).items.map(({ label }) => label);
};

describe("examples", () => {
  it.each(dslExamples)("$id reads as a net that compiles", ({ text }) => {
    const { net, diagnostics } = analyzeDsl(text);
    expect(diagnostics).toEqual([]);
    const checked = checkDefinition(net!);
    expect(checked.itemDiagnostics).toEqual([]);
    expect(checked.isValid).toBe(true);
    expect(() => compilePetrinautModel({ sdcpn: net! })).not.toThrow();
  });
});

describe("declarations", () => {
  it("reads a place with no block and one with its optional properties", () => {
    const { net, title } = analyzeDsl(`
      net "Buffers"
      place Buffer
      place BufferWithCapacity {
        capacity 2
      }
    `);
    expect(title).toBe("Buffers");
    expect(net?.places).toEqual([
      { id: "Buffer", colorId: null, dynamicsEnabled: false, x: 0, y: 0 },
      {
        id: "BufferWithCapacity",
        colorId: null,
        dynamicsEnabled: false,
        capacity: 2,
        x: 0,
        y: 0,
      },
    ]);
  });

  it("reads the arcs of a transition with weights and input modes", () => {
    const { net } = analyzeDsl(`
      place A
      place B
      place Gate
      place Scrap
      transition Move {
        2 A, read Gate, inhibit 3 Scrap -> B, 2 A
        guard { return true; }
      }
      transition Source { -> A }
      transition Sink { B -> }
    `);
    const [move, source, sink] = net!.transitions;
    expect(move).toMatchObject({
      inputArcs: [
        { placeId: "A", weight: 2, type: "standard" },
        { placeId: "Gate", weight: 1, type: "read" },
        { placeId: "Scrap", weight: 3, type: "inhibitor" },
      ],
      outputArcs: [
        { placeId: "B", weight: 1 },
        { placeId: "A", weight: 2 },
      ],
      lambdaType: "predicate",
      lambdaCode: "return true;",
    });
    expect(source).toMatchObject({ inputArcs: [], lambdaType: "predicate" });
    expect(sink).toMatchObject({ outputArcs: [] });
  });

  it("takes a rate as a number or as a function body", () => {
    const { net } = analyzeDsl(`
      place A
      transition Fast { -> A
        rate 2.5 }
      transition Slow {
        -> A
        rate {
          const base = 0.5;
          return base / 2;
        }
      }
    `);
    expect(net!.transitions.map((transition) => transition.lambdaCode)).toEqual(
      ["return 2.5;", "const base = 0.5;\nreturn base / 2;"],
    );
    expect(net!.transitions[0]!.lambdaType).toBe("stochastic");
  });

  it("infers the type of a parameter and takes one from its block", () => {
    const { net } = analyzeDsl(`
      parameter rate = 0.5
      parameter retries = 3 { type Integer name "Retries" }
      parameter enabled = true
    `);
    expect(net!.parameters).toEqual([
      { id: "rate", name: "rate", type: "real", defaultValue: "0.5" },
      { id: "retries", name: "Retries", type: "integer", defaultValue: "3" },
      { id: "enabled", name: "enabled", type: "boolean", defaultValue: "true" },
    ]);
  });

  it("writes a metric as the code its expression lowers to", () => {
    const { net } = analyzeDsl(`
      place Queue
      metric Backlog = Queue * 2 { description "Twice the queue." }
      constraint Bounded = ALWAYS(Backlog < 10)
    `);
    expect(net!.metrics).toEqual([
      {
        id: "Backlog",
        description: "Twice the queue.",
        code: '// expression: Queue * 2\nreturn (state.places["Queue"].count * 2);',
      },
    ]);
    expect(net!.constraints).toEqual([
      { id: "Bounded", expression: "ALWAYS(Backlog < 10)" },
    ]);
  });

  it("reads the tokens of a typed place in the order of its dimensions", () => {
    const { net } = analyzeDsl(`
      type Job { size: Integer, urgent: Boolean }
      parameter speed = 1
      place Queue { type Job }
      place Idle
      scenario Busy {
        name "Busy day"
        Queue = [{ urgent: true, size: 3 }, { size: 1, urgent: false }]
        Idle = 2
        speed = 4
      }
    `);
    expect(net!.scenarios).toEqual([
      {
        id: "Busy",
        name: "Busy day",
        scenarioParameters: [],
        parameterOverrides: { speed: "4" },
        initialState: {
          type: "per_place",
          content: {
            Queue: [
              [3, true],
              [1, false],
            ],
            Idle: "2",
          },
        },
      },
    ]);
  });
});

describe("diagnostics", () => {
  it("keeps the net while only an expression does not check", () => {
    const text = "place Queue\nmetric Load = Queu + 1\n";
    const { net, diagnostics } = analyzeDsl(text);
    expect(net).not.toBeNull();
    expect(diagnostics).toHaveLength(1);
    expect(text.slice(diagnostics[0]!.from, diagnostics[0]!.to)).toBe("Queu");
  });

  it("gives no net while the text does not hold together", () => {
    expect(analyzeDsl("place Queue\nplace Queue\n").net).toBeNull();
    expect(analyzeDsl("place Queue {\n").net).toBeNull();
  });

  it("points at what it cannot read", () => {
    expect(
      problems(`
        place queue
        place Buffer capacity 2
        place Store { size 3 }
        place Store
        transition Move {
          Store -> Missing
          rate 1
          guard { return true; }
        }
        transition Typo { rat 0.5 }
        hello world
      `),
    ).toEqual([
      {
        at: "queue",
        message: expect.stringContaining("PascalCase") as string,
      },
      {
        at: "capacity 2",
        message:
          "This is not read on the line of a place. Its properties go in a block: `place Buffer { … }`.",
      },
      {
        at: "Store",
        message:
          "`Store` is declared 2 times. Every ID of a net is unique, whatever it names.",
      },
      {
        at: "size",
        message:
          "`size` is not a property of a place. A place takes `type`, `capacity` and `description`.",
      },
      {
        at: "Store",
        message:
          "`Store` is declared 2 times. Every ID of a net is unique, whatever it names.",
      },
      { at: "Missing", message: "No place is called `Missing`." },
      {
        at: "guard",
        message:
          "A transition has a `rate` or a `guard`, and this one has both.",
      },
      {
        at: "rat 0.5 ",
        message:
          "This is neither the arcs of the transition, which read `Inputs -> Outputs`, nor one of its properties: `rate`, `guard`, `kernel` and `description`.",
      },
      {
        at: "hello world",
        message:
          "A line here starts a declaration: `net`, `type`, `parameter`, `place`, `transition`, `metric`, `constraint` and `scenario`.",
      },
    ]);
  });

  it("reads the properties of a token type in brackets and its dimensions in its block", () => {
    const { net, diagnostics } = analyzeDsl(`
      type Signal
      type Alarm [color: #ef4444]
      type Ticket [color: #125ef7, description: "A request, with its age."] {
        age: Real
        urgent: Boolean
        name: String
        owner: Uuid
      }
      type Job
      {
        size: Integer // in units
      }
    `);
    expect(diagnostics).toEqual([]);
    expect(net!.types).toEqual([
      {
        id: "Signal",
        iconSlug: "circle",
        displayColor: "#3b82f6",
        elements: [],
      },
      {
        id: "Alarm",
        iconSlug: "circle",
        displayColor: "#ef4444",
        elements: [],
      },
      {
        id: "Ticket",
        description: "A request, with its age.",
        iconSlug: "circle",
        displayColor: "#125ef7",
        elements: [
          { id: "age", type: "real" },
          { id: "urgent", type: "boolean" },
          { id: "name", type: "string" },
          { id: "owner", type: "uuid" },
        ],
      },
      {
        id: "Job",
        iconSlug: "circle",
        displayColor: "#ef4444",
        elements: [{ id: "size", type: "integer" }],
      },
    ]);
  });

  it("says where each part of a token type goes", () => {
    expect(
      problems(`
        type Old(age: real) {
          color "#125ef7"
          age: real
          size Integer
          wait:
        }
      `),
    ).toEqual([
      {
        at: "(age: real) ",
        message:
          "This is not read on the line of a token type. Its properties go in square brackets and its dimensions in a block: `type Old [color: #3b82f6] { age: Real }`.",
      },
      {
        at: "color",
        message:
          "`color` is a property of the token type. It goes in square brackets after the ID, as in `type Old [color: …]`.",
      },
      {
        at: "real",
        message:
          "`real` is not a type of dimension. A dimension is `Real`, `Integer`, `Boolean`, `Uuid` and `String`.",
      },
      {
        at: "size",
        message: "A dimension is written `name: Type`, as in `size: Real`.",
      },
      {
        at: "wait",
        message: "A dimension is written `name: Type`, as in `wait: Real`.",
      },
    ]);
  });

  it("checks what stands between the brackets of a token type", () => {
    expect(
      problems(
        [
          'type A [color: "#125ef7"]',
          "type B [color: #12f]",
          "type C [shape: round, color #125ef7]",
          'type D [color: #125ef7 description: "Two"]',
          "type E [color: #125ef7, color: #000000]",
          "type F [color: #125ef7",
          "place P",
        ].join("\n"),
      ),
    ).toEqual([
      {
        at: "color",
        message: "`color` takes a color written `#rrggbb`, as in `#3b82f6`.",
      },
      {
        at: "#12f",
        message: "A color is written `#rrggbb`, as in `#3b82f6`.",
      },
      {
        at: "shape",
        message:
          "`shape` is not a property of a token type. A token type takes `color` and `description`.",
      },
      {
        at: "color",
        message:
          "A property in square brackets takes a colon, as in `color: …`.",
      },
      {
        at: "d",
        message: "Two properties in square brackets are separated by `,`.",
      },
      { at: "color", message: "`color` is already set here." },
      { at: "[", message: "This `[` is not closed on its line: add `]`." },
    ]);
    expect(
      analyzeDsl("type F [color: #125ef7\nplace P\n").document.declarations.map(
        ({ kind }) => kind,
      ),
    ).toEqual(["type", "place"]);
  });

  it("asks for a kernel where a transition makes tokens that carry values", () => {
    const text = `
      type Job { size: Integer }
      place Queue { type Job }
      transition Arrive { -> Queue
        rate 1 }
    `;
    expect(analyzeDsl(text).net).not.toBeNull();
    expect(problems(text)).toEqual([
      {
        at: "Arrive",
        message:
          "`Arrive` puts tokens in `Queue`, and a token there carries values: a `kernel` says what each new token holds.",
      },
    ]);
  });

  it("checks what a scenario sets against the place or the parameter", () => {
    expect(
      problems(`
        type Job { size: Integer }
        parameter speed = 1
        place Queue { type Job }
        place Idle
        scenario Day {
          Queue = 3
          Idle = [{ size: 1 }]
          speed = true
          Nowhere = 1
          Queue = [{ size: 1 }]
        }
      `).map(({ at }) => at),
    ).toEqual(["3", "[{ size: 1 }]", "true", "Nowhere", "Queue"]);
  });

  it("does not let an open parenthesis take the next declaration", () => {
    const { document } = analyzeDsl("place A\nmetric Load = MAX(A,\nplace B\n");
    expect(document.declarations.map(({ kind }) => kind)).toEqual([
      "place",
      "metric",
      "place",
    ]);
  });

  it("ends a quoted name with its line", () => {
    const { document, net } = analyzeDsl(
      'place A\nmetric Load = A + "x\nparameter rate = 5\nplace C\n',
    );
    expect(document.declarations.map(({ kind }) => kind)).toEqual([
      "place",
      "metric",
      "parameter",
      "place",
    ]);
    expect(net?.parameters.map(({ id }) => id)).toEqual(["rate"]);
  });

  it("reads a comment inside an open parenthesis as spaces", () => {
    const text =
      "place Waiting\nplace Served\nmetric Longest = MAX(\n  Waiting, // the queue\n  Served\n)\n";
    const { document, diagnostics } = analyzeDsl(text);
    expect(diagnostics).toEqual([]);
    const metric = document.declarations[2];
    const expression = metric?.kind === "metric" ? metric.expression : null;
    expect(expression?.text).toBe(
      text
        .slice(expression!.from, expression!.to)
        .replace("// the queue", " ".repeat(12)),
    );
  });

  it("opens a block on the line of its declaration or on the next one", () => {
    expect(
      analyzeDsl("place A\n{\n  capacity 3\n}\n").net?.places[0]?.capacity,
    ).toBe(3);
    expect(
      problems("place A\n\n// place B is gone\n{\n  capacity 3\n}\n"),
    ).toEqual([
      {
        at: "{",
        message:
          "This block follows no declaration. A block opens on the line of its declaration, or on the next one.",
      },
    ]);
  });

  it("refuses a rate below zero and a comma no place follows", () => {
    expect(
      problems(`
        place A
        place B
        transition Leak {
          A, -> B
          rate -1
        }
      `),
    ).toEqual([
      { at: ",", message: "A place is expected after this comma." },
      { at: "-1", message: "A rate is a number, 0 or more." },
    ]);
  });

  it("keeps every diagnostic inside the text", () => {
    for (const text of [
      'net "abc\\',
      "place A\nmetric Load = A +",
      "place A\nscenario Start {\n A = [{",
    ]) {
      const { diagnostics } = analyzeDsl(text);
      expect(diagnostics.length).toBeGreaterThan(0);
      for (const { from, to } of diagnostics) {
        expect(from).toBeLessThanOrEqual(to);
        expect(to).toBeLessThanOrEqual(text.length);
      }
    }
  });

  it("answers for a text too long or too deep to follow", () => {
    const longBody = `place A\ntransition Loop {\n  A -> A\n  rate {\n${"    x;\n".repeat(150_000)}  }\n}\n`;
    expect(analyzeDsl(longBody).net?.transitions).toHaveLength(1);

    const deep = `metric Deep = ${"(".repeat(200_000)}1${")".repeat(200_000)}\n`;
    expect(analyzeDsl(deep).net).toBeNull();
    expect(() => completeDsl(deep, 20)).not.toThrow();
  });
});

describe("completion", () => {
  const net = `
type Job {
  size: Integer
  urgent: Boolean
}
parameter speed = 1
place Queue { type Job }
place Idle
`;

  it("offers the declarations on an empty line", () => {
    expect(offered(`${net}pl|`)).toEqual([
      "net",
      "type",
      "parameter",
      "place",
      "transition",
      "metric",
      "constraint",
      "scenario",
    ]);
    expect(offered(`net "N"\n|`)).not.toContain("net");
  });

  it("offers the properties a block has not set, and the values of one", () => {
    expect(offered(`${net}place Done {\n  capacity 2\n  |\n}`)).toEqual([
      "type",
      "description",
    ]);
    expect(offered(`${net}place Done {\n  type |\n}`)).toEqual(["Job"]);
    expect(offered(`parameter n = 1 {\n  type |\n}`)).toEqual([
      "Real",
      "Integer",
      "Boolean",
    ]);
  });

  it("offers the properties of a token type between its brackets, and the types of a dimension", () => {
    expect(offered("type Job [|]")).toEqual(["color", "description"]);
    expect(offered("type Job [color: #10b981, |]")).toEqual(["description"]);
    expect(offered("type Job [color: |]")).toEqual([]);
    expect(offered('type Job [description: "Sized, |"]')).toEqual([]);
    expect(offered("type Job {\n  size: |\n}")).toEqual([
      "Real",
      "Integer",
      "Boolean",
      "Uuid",
      "String",
    ]);
    expect(offered("type Job {\n  size: In|\n}")).toContain("Integer");
    expect(offered("type Job {\n  |\n}")).toEqual([]);
  });

  it("offers places on a line of arcs, and how an input is read", () => {
    expect(offered(`${net}transition Serve {\n  |\n}`)).toEqual([
      "rate",
      "guard",
      "kernel",
      "description",
      "Queue",
      "Idle",
      "read",
      "inhibit",
    ]);
    expect(offered(`${net}transition Serve {\n  Queue -> |\n}`)).toEqual([
      "Queue",
      "Idle",
    ]);
  });

  it("offers the names and the functions an expression reads", () => {
    const names = offered(`${net}metric Load = |`);
    expect(names).toEqual(expect.arrayContaining(["Queue", "Idle", "speed"]));
    expect(names).toContain("AVERAGE");
    expect(names).not.toContain("ALWAYS");
    expect(offered(`${net}constraint Calm = |`)).toContain("ALWAYS");
    expect(offered(`${net}metric Load = Queue.|`)).toEqual([
      "count",
      "size",
      "urgent",
    ]);
    expect(offered(`${net}metric Load = SUM(Queue, .|)`)).toEqual([
      "size",
      "urgent",
    ]);
  });

  it("offers what a function body reads", () => {
    const body = (code: string) =>
      offered(
        `${net}transition Serve {\n  Queue -> Idle\n  rate { ${code} }\n}`,
      );
    expect(body("return |")).toEqual(["parameters", "input"]);
    expect(body("return parameters.|")).toEqual(["speed"]);
    expect(body("return input.|")).toEqual(["Queue"]);
  });

  it("offers nothing inside a comment", () => {
    expect(offered(`${net}transition Work {\n  // Que|\n}`)).toEqual([]);
    expect(offered(`${net}// pl|`)).toEqual([]);
  });

  it("offers what a scenario can still set", () => {
    expect(offered(`${net}scenario Day {\n  Idle = 2\n  |\n}`)).toEqual([
      "name",
      "description",
      "Queue",
      "speed",
    ]);
  });
});
