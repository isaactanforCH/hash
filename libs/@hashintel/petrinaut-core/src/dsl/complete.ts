/**
 * Completion for the net DSL: what can be written at an offset of a text.
 * It reads the same tree and the same tables as the parser, so it offers
 * what the parser reads.
 */
import { analyzeExpression } from "../expression/expression";
import { expressionFunctions, signatureOf } from "../expression/functions";
import { buildNet } from "./build-net";
import { parseDsl } from "./parse";
import {
  dslArcModes,
  dslDeclarationKinds,
  dslDimensionTypes,
  dslParameterTypes,
  dslProperties,
  propertyOf,
  type DslDeclaration,
  type DslDeclarationKind,
  type DslExpressionDeclaration,
  type DslTransitionDeclaration,
} from "./syntax";

import type { ExpressionModel } from "../expression/model";

export type DslCompletionKind =
  | "keyword"
  | "property"
  | "type"
  | "parameter"
  | "place"
  | "metric"
  | "function"
  | "attribute"
  | "value";

export type DslCompletion = {
  label: string;
  kind: DslCompletionKind;
  /** One line beside the label. */
  detail?: string;
  /**
   * What is written, where it is more than the label, in the snippet syntax
   * of the Language Server Protocol: `${1:Name}` is a part to fill in and
   * `$0` is where the caret ends.
   */
  snippet?: string;
};

export type DslCompletions = {
  /** The word the caret is in, which the chosen item replaces. */
  from: number;
  to: number;
  items: DslCompletion[];
};

/** A part of a snippet to fill in, with what it holds until then. */
const part = (index: number, placeholder: string): string =>
  `\${${index}:${placeholder}}`;

const declarationSnippets: Record<
  DslDeclarationKind,
  { detail: string; snippet: string }
> = {
  net: { detail: "The title of the net", snippet: 'net "$0"' },
  type: {
    detail: "A token type, with what each token carries",
    snippet: `type ${part(1, "Name")} {\n\t${part(2, "dimension")}: ${part(0, "Real")}\n}`,
  },
  parameter: {
    detail: "A value code reads as parameters.<id>",
    snippet: `parameter ${part(1, "name")} = ${part(0, "1")}`,
  },
  place: { detail: "A place", snippet: `place ${part(0, "Name")}` },
  transition: {
    detail: "A transition, with its arcs and when it fires",
    snippet: `transition ${part(1, "Name")} {\n\t${part(2, "Input")} -> ${part(3, "Output")}\n\trate ${part(0, "1")}\n}`,
  },
  metric: {
    detail: "A number read at each instant of a run",
    snippet: `metric ${part(1, "Name")} = $0`,
  },
  constraint: {
    detail: "A condition a run should meet",
    snippet: `constraint ${part(1, "Name")} = $0`,
  },
  scenario: {
    detail: "A starting state: tokens and parameter values",
    snippet: `scenario ${part(1, "Name")} {\n\t$0\n}`,
  },
};

const propertySnippets: Record<string, { detail: string; snippet: string }> = {
  description: { detail: "A text for readers", snippet: 'description "$0"' },
  type: { detail: "Its type", snippet: "type $0" },
  name: { detail: "A label for readers", snippet: 'name "$0"' },
  capacity: {
    detail: "The most tokens it holds",
    snippet: `capacity ${part(0, "1")}`,
  },
  rate: {
    detail: "How often it fires per second: a number or a function body",
    snippet: `rate ${part(0, "1")}`,
  },
  guard: {
    detail: "Whether it may fire: a function body that returns a condition",
    snippet: "guard { return $0; }",
  },
  kernel: {
    detail: "The tokens it puts in its outputs: a function body",
    snippet: "kernel {\n\treturn { $0 };\n}",
  },
};

/** The properties a token type writes in square brackets, as `key: value`. */
const bracketSnippets: Record<string, { detail: string; snippet: string }> = {
  color: {
    detail: "The colour of its tokens, as #rrggbb",
    snippet: "color: #$0",
  },
  description: { detail: "A text for readers", snippet: 'description: "$0"' },
};

const expressionKeywords = ["and", "or", "not", "true", "false"] as const;

const named = (
  labels: readonly string[],
  kind: DslCompletionKind,
  detail: string,
): DslCompletion[] => labels.map((label) => ({ label, kind, detail }));

/** The ids the text declares for one kind, whether or not the text is a net yet. */
const idsOf = (
  declarations: readonly DslDeclaration[],
  kind: DslDeclarationKind,
): string[] =>
  declarations.flatMap((declaration) =>
    declaration.kind === kind && declaration.name !== null
      ? [declaration.name.text]
      : [],
  );

const expressionItems = (
  declaration: DslExpressionDeclaration,
  model: ExpressionModel,
  text: string,
  from: number,
): DslCompletion[] => {
  if (text[from - 1] === ".") {
    const written = declaration.expression;
    if (written === null) {
      return [];
    }
    const { memberScopes } = analyzeExpression(
      written.text,
      model,
      declaration.kind === "metric"
        ? { kind: "metric", self: declaration.name?.text }
        : { kind: "constraint" },
    );
    const position = from - written.from;
    const scope = memberScopes.find(
      (candidate) => candidate.from <= position && position <= candidate.to,
    );
    if (scope === undefined) {
      return [];
    }
    const attributes =
      model.places.find((place) => place.name === scope.place)?.attributes ??
      [];
    return [
      ...(scope.of === "tokens"
        ? named(["count"], "attribute", "How many tokens the place holds")
        : []),
      ...attributes.map((attribute): DslCompletion => ({
        label: attribute.name,
        kind: "attribute",
        detail: attribute.type,
      })),
    ];
  }
  return [
    ...named(
      model.places.map((place) => place.name),
      "place",
      "place",
    ),
    ...named(
      model.parameters.map((parameter) => parameter.variableName),
      "parameter",
      "parameter",
    ),
    ...named(
      model.metrics
        .map((metric) => metric.name)
        .filter((name) => name !== declaration.name?.text),
      "metric",
      "metric",
    ),
    ...expressionFunctions
      // A metric is a number at one instant: it reads no stretch of a run.
      .filter(
        (entry) => declaration.kind === "constraint" || entry.group !== "time",
      )
      .map((entry): DslCompletion => ({
        label: entry.name,
        kind: "function",
        detail: `${signatureOf(entry)}: ${entry.description}`,
        snippet: `${entry.name}($0)`,
      })),
    ...named(expressionKeywords, "keyword", "expression"),
  ];
};

/** Inside a function body: the names it reads, and what they hold after a dot. */
const codeItems = (
  declaration: DslTransitionDeclaration,
  parameters: readonly string[],
  before: string,
): DslCompletion[] => {
  if (/\bparameters\.$/u.test(before)) {
    return named(parameters, "parameter", "parameter");
  }
  if (/\binput\.$/u.test(before)) {
    return named(
      (declaration.arcs?.inputs ?? []).map((term) => term.place.text),
      "place",
      "input place",
    );
  }
  if (before.endsWith(".")) {
    return [];
  }
  return [
    { label: "parameters", kind: "value", detail: "The parameters of the net" },
    {
      label: "input",
      kind: "value",
      detail: "The tokens of each input place",
    },
  ];
};

/** The properties `declaration` does not set yet, each written by `snippets`. */
const propertyItems = (
  declaration: DslDeclaration,
  snippets: Record<
    string,
    { detail: string; snippet: string }
  > = propertySnippets,
): DslCompletion[] =>
  Object.keys(dslProperties[declaration.kind])
    .filter((key) => propertyOf(declaration, key) === undefined)
    .map((key) => ({
      label: key,
      kind: "property",
      ...snippets[key]!,
    }));

/** Where `line`, the start of a line, ends: in a `//` comment, in a text, or in neither. */
const endOf = (line: string): "comment" | "text" | "code" => {
  let quoted = false;
  for (let index = 0; index < line.length; index++) {
    const character = line[index];
    if (character === '"') {
      quoted = !quoted;
    } else if (quoted && character === "\\") {
      index += 1;
    } else if (!quoted && line.startsWith("//", index)) {
      return "comment";
    }
  }
  return quoted ? "text" : "code";
};

const complete = (text: string, offset: number): DslCompletions => {
  const from =
    offset - /[A-Za-z0-9_]*$/u.exec(text.slice(0, offset))![0].length;
  const result = (items: DslCompletion[]): DslCompletions => ({
    from,
    to: offset,
    items,
  });
  const lineStart = text.lastIndexOf("\n", from - 1) + 1;
  if (endOf(text.slice(lineStart, from)) === "comment") {
    return result([]);
  }

  const { document } = parseDsl(text);
  const { declarations } = document;
  const declaration = declarations.find(
    (candidate) => candidate.from < from && offset <= candidate.to,
  );

  if (declaration === undefined) {
    const before = text.slice(lineStart, from);
    if (before.trim() !== "") {
      return result([]);
    }
    const hasNet = declarations.some((candidate) => candidate.kind === "net");
    return result(
      dslDeclarationKinds
        .filter((kind) => kind !== "net" || !hasNet)
        .map((kind) => ({
          label: kind,
          kind: "keyword",
          ...declarationSnippets[kind],
        })),
    );
  }

  const { block } = declaration;
  const inBlock =
    block !== null && block.from < from && (!block.closed || offset < block.to);

  if (declaration.kind === "type") {
    const { brackets } = declaration;
    if (
      brackets !== null &&
      brackets.from < from &&
      (!brackets.closed || offset < brackets.to)
    ) {
      // Between the brackets: a property where one starts.
      const written = text.slice(brackets.from + 1, from);
      const starts =
        endOf(written) === "code" &&
        written.slice(written.lastIndexOf(",") + 1).trim() === "";
      return result(starts ? propertyItems(declaration, bracketSnippets) : []);
    }
    // In the block: the type of a dimension, after its colon.
    const typed =
      inBlock &&
      text
        .slice(Math.max(lineStart, block.from + 1), from)
        .trimEnd()
        .endsWith(":");
    return result(
      typed ? named(dslDimensionTypes, "type", "dimension type") : [],
    );
  }

  if (!inBlock) {
    if (
      (declaration.kind === "metric" || declaration.kind === "constraint") &&
      declaration.expressionFrom !== null &&
      from >= declaration.expressionFrom &&
      (block === null || offset <= block.from)
    ) {
      return result(
        expressionItems(declaration, buildNet(document).model, text, from),
      );
    }
    return result([]);
  }

  // Inside the block: a function body first, then the line the caret is on.
  const code = declaration.properties.find(
    ({ value }) =>
      value?.kind === "code" &&
      value.raw.from <= from &&
      offset <= value.raw.to,
  )?.value;
  if (code?.kind === "code") {
    return result(
      declaration.kind === "transition"
        ? codeItems(
            declaration,
            idsOf(declarations, "parameter"),
            text.slice(code.raw.from, from),
          )
        : [],
    );
  }

  const before = text.slice(Math.max(lineStart, block.from + 1), from);
  const atStart = before.trim() === "";
  const key = /^\s*([a-z]+)\s+$/u.exec(before)?.[1];
  const places = named(idsOf(declarations, "place"), "place", "place");

  switch (declaration.kind) {
    case "place":
      if (key === "type") {
        return result(named(idsOf(declarations, "type"), "type", "token type"));
      }
      break;
    case "parameter":
      if (key === "type") {
        return result(named(dslParameterTypes, "type", "parameter type"));
      }
      break;
    case "transition": {
      const first = /^\s*([A-Za-z_][A-Za-z0-9_]*)/u.exec(before)?.[1];
      if (
        first !== undefined &&
        Object.hasOwn(dslProperties.transition, first)
      ) {
        return result([]);
      }
      const modes = before.includes("->")
        ? []
        : named(dslArcModes, "keyword", "how the transition reads the place");
      return result([
        ...(atStart ? propertyItems(declaration) : []),
        ...places,
        ...modes,
      ]);
    }
    case "scenario":
      if (atStart) {
        const set = new Set(
          declaration.assignments.map((assignment) => assignment.target.text),
        );
        const settable = [
          ...places,
          ...named(idsOf(declarations, "parameter"), "parameter", "parameter"),
        ].filter(({ label }) => !set.has(label));
        return result([
          ...propertyItems(declaration),
          ...settable.map((item) => ({
            ...item,
            snippet: `${item.label} = $0`,
          })),
        ]);
      }
      break;
    default:
      break;
  }
  return result(atStart ? propertyItems(declaration) : []);
};

/**
 * What can be written at `offset` of `text`. It answers for any text: one
 * the parser cannot follow gets nothing offered.
 */
export const completeDsl = (text: string, offset: number): DslCompletions => {
  try {
    return complete(text, offset);
  } catch {
    return { from: offset, to: offset, items: [] };
  }
};
