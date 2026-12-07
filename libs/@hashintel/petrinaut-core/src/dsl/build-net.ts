/**
 * The net a parsed text describes, with what in the text does not hold
 * together: an id that is not one, a name nothing declares, a value of the
 * wrong kind, an expression that does not check.
 */
import { analyzeExpression } from "../expression/expression";
import { writeMetricExpression } from "../expression/metric-code";
import { expressionModelOfNet } from "../expression/net-model";
import { validateEntityId, type EntityIdKind } from "../validation/entity-id";
import { createUserKeyedRecord, defineOwn } from "../validation/record-keys";
import {
  dslDimensionTypes,
  dslParameterTypes,
  listWords,
  propertyOf,
  type DslAssignment,
  type DslDeclaration,
  type DslDeclarationKind,
  type DslDiagnostic,
  type DslDimensionType,
  type DslDocument,
  type DslExpressionDeclaration,
  type DslRows,
  type DslValue,
  type Span,
} from "./syntax";

import type { ExpressionModel, ExpressionTarget } from "../expression/model";
import type {
  Color,
  ColorElementType,
  InputArc,
  Metric,
  ModelConstraint,
  OutputArc,
  Parameter,
  Place,
  Scenario,
  SDCPN,
  Transition,
} from "../types/sdcpn";

type NamedKind = Exclude<DslDeclarationKind, "net">;

const entityKinds: Record<NamedKind, EntityIdKind> = {
  type: "type",
  parameter: "parameter",
  place: "place",
  transition: "transition",
  metric: "metric",
  constraint: "constraint",
  scenario: "scenario",
};

/** The colours token types take in turn, where the text gives none. */
const typeColors = [
  "#3b82f6",
  "#f59e0b",
  "#10b981",
  "#ef4444",
  "#8b5cf6",
  "#14b8a6",
] as const;

const arcTypes: Record<string, InputArc["type"]> = {
  read: "read",
  inhibit: "inhibitor",
};

/** The type of the model each type name of the DSL stands for. */
const modelTypes = {
  Real: "real",
  Integer: "integer",
  Boolean: "boolean",
  Uuid: "uuid",
  String: "string",
} as const satisfies Record<DslDimensionType, ColorElementType>;

/** The name the DSL writes each type of the model with. */
const typeNames = Object.fromEntries(
  Object.entries(modelTypes).map(([name, type]) => [type, name]),
) as Record<ColorElementType, DslDimensionType>;

/** A value a dimension of each type takes, for a message that shows one. */
const exampleValues: Record<ColorElementType, string> = {
  real: "0",
  integer: "0",
  boolean: "false",
  uuid: '"…"',
  string: '"…"',
};

type TokenRow = (number | boolean | string)[];

export type DslBuild = {
  /** Built whatever the text holds: read it only where `structure` is empty. */
  net: SDCPN;
  /** The names an expression of the net reads. */
  model: ExpressionModel;
  /** What keeps the text from being a net. */
  structure: DslDiagnostic[];
  /** What does not check in an expression or is missing for a run. The net is a net all the same. */
  content: DslDiagnostic[];
};

const valueOf = <Kind extends DslValue["kind"]>(
  declaration: DslDeclaration,
  key: string,
  kind: Kind,
): Extract<DslValue, { kind: Kind }> | undefined => {
  const value = propertyOf(declaration, key)?.value;
  return value?.kind === kind
    ? (value as Extract<DslValue, { kind: Kind }>)
    : undefined;
};

const describe = (declaration: DslDeclaration): { description?: string } => {
  const description = valueOf(declaration, "description", "text");
  return description === undefined ? {} : { description: description.value };
};

/** The net of `document`, and every diagnostic that is not one of syntax. */
export const buildNet = (document: DslDocument): DslBuild => {
  const structure: DslDiagnostic[] = [];
  const content: DslDiagnostic[] = [];
  const error = (span: Span, message: string): void => {
    structure.push({
      from: span.from,
      to: Math.max(span.to, span.from + 1),
      severity: "error",
      message,
    });
  };

  // The ids: each one of its kind, and no two alike.
  const sharing = new Map<string, DslDeclaration[]>();
  for (const declaration of document.declarations) {
    if (declaration.kind === "net" || declaration.name === null) {
      continue;
    }
    const id = declaration.name.text;
    const validation = validateEntityId(entityKinds[declaration.kind], id);
    if (!validation.valid) {
      error(declaration.name, validation.error);
    }
    sharing.set(id, [...(sharing.get(id) ?? []), declaration]);
  }
  for (const [id, declarations] of sharing) {
    if (declarations.length > 1) {
      for (const declaration of declarations) {
        error(
          declaration.name!,
          `\`${id}\` is declared ${declarations.length} times. Every ID of a net is unique, whatever it names.`,
        );
      }
    }
  }

  /** The declarations of one kind that have an id, the first of each id. */
  const declared = <Kind extends NamedKind>(kind: Kind) =>
    document.declarations.flatMap((declaration) =>
      declaration.kind === kind &&
      declaration.name !== null &&
      sharing.get(declaration.name.text)?.[0] === declaration
        ? [
            {
              declaration: declaration as Extract<
                DslDeclaration,
                { kind: Kind }
              >,
              id: declaration.name.text,
            },
          ]
        : [],
    );

  const types = declared("type").map(({ declaration, id }, index): Color => {
    const seen = new Set<string>();
    const elements: Color["elements"] = [];
    for (const dimension of declaration.dimensions) {
      const name = dimension.name.text;
      const validation = validateEntityId("typeElement", name);
      if (!validation.valid) {
        error(dimension.name, validation.error);
      }
      if (seen.has(name)) {
        error(
          dimension.name,
          `\`${name}\` is already a dimension of \`${id}\`.`,
        );
      }
      seen.add(name);
      if (dimension.type === null) {
        continue;
      }
      const written = dimension.type.text;
      const type = dslDimensionTypes.find((candidate) => candidate === written);
      if (type === undefined) {
        error(
          dimension.type,
          `\`${written}\` is not a type of dimension. A dimension is ${listWords(dslDimensionTypes)}.`,
        );
        continue;
      }
      elements.push({ id: name, type: modelTypes[type] });
    }
    const color = valueOf(declaration, "color", "color");
    if (color !== undefined && !/^#[0-9a-fA-F]{6}$/u.test(color.value)) {
      error(color, "A color is written `#rrggbb`, as in `#3b82f6`.");
    }
    return {
      id,
      ...describe(declaration),
      iconSlug: "circle",
      displayColor:
        color?.value ?? typeColors[index % typeColors.length] ?? "#3b82f6",
      elements,
    };
  });
  const typeById = new Map(types.map((type) => [type.id, type]));

  const parameters = declared("parameter").flatMap(
    ({ declaration, id }): Parameter[] => {
      const { value } = declaration;
      if (value === null) {
        return [];
      }
      const written = valueOf(declaration, "type", "word");
      const named = dslParameterTypes.find(
        (candidate) => candidate === written?.text,
      );
      if (written !== undefined && named === undefined) {
        error(
          written,
          `\`${written.text}\` is not a type of parameter. A parameter is ${listWords(dslParameterTypes)}.`,
        );
      }
      const type =
        named === undefined
          ? value.kind === "boolean"
            ? "boolean"
            : "real"
          : modelTypes[named];
      if (type === "boolean" && value.kind !== "boolean") {
        error(value, "A parameter of type Boolean is true or false.");
      } else if (type !== "boolean" && value.kind === "boolean") {
        error(value, `A parameter of type ${typeNames[type]} takes a number.`);
      } else if (
        type === "integer" &&
        value.kind === "number" &&
        !Number.isInteger(value.value)
      ) {
        error(value, "A parameter of type Integer takes a whole number.");
      }
      return [
        {
          id,
          name: valueOf(declaration, "name", "text")?.value ?? id,
          type,
          defaultValue:
            value.kind === "boolean" ? String(value.value) : value.text,
        },
      ];
    },
  );
  const parameterById = new Map(
    parameters.map((parameter) => [parameter.id, parameter]),
  );

  const places = declared("place").map(({ declaration, id }): Place => {
    const type = valueOf(declaration, "type", "word");
    if (type !== undefined && !typeById.has(type.text)) {
      error(type, `No token type is called \`${type.text}\`.`);
    }
    const capacity = valueOf(declaration, "capacity", "number");
    const capacityFits =
      capacity !== undefined &&
      Number.isInteger(capacity.value) &&
      capacity.value >= 0;
    if (capacity !== undefined && !capacityFits) {
      error(capacity, "A capacity is a whole number of tokens, 0 or more.");
    }
    return {
      id,
      ...describe(declaration),
      colorId: type !== undefined && typeById.has(type.text) ? type.text : null,
      dynamicsEnabled: false,
      ...(capacityFits ? { capacity: capacity.value } : {}),
      x: 0,
      y: 0,
    };
  });
  const placeById = new Map(places.map((place) => [place.id, place]));

  /** The dimensions the tokens of a place carry. None for a place with no token type. */
  const dimensionsOf = (placeId: string): Color["elements"] => {
    const colorId = placeById.get(placeId)?.colorId;
    return colorId == null ? [] : (typeById.get(colorId)?.elements ?? []);
  };

  const transitions = declared("transition").map(
    ({ declaration, id }): Transition => {
      const arcsOf = <IsInput extends boolean>(
        isInput: IsInput,
      ): (IsInput extends true ? InputArc : OutputArc)[] => {
        const seen = new Set<string>();
        const terms = isInput
          ? declaration.arcs?.inputs
          : declaration.arcs?.outputs;
        return (terms ?? []).flatMap((term) => {
          const placeId = term.place.text;
          let fits = true;
          if (!placeById.has(placeId)) {
            error(term.place, `No place is called \`${placeId}\`.`);
            fits = false;
          }
          if (seen.has(placeId)) {
            error(
              term.place,
              `\`${placeId}\` is already on this side of the arrow. A weight says how many tokens, as in \`2 ${placeId}\`.`,
            );
            fits = false;
          }
          seen.add(placeId);
          if (
            term.weight !== null &&
            (!Number.isInteger(term.weight.value) || term.weight.value < 1)
          ) {
            error(
              term.weight,
              "A weight is a whole number of tokens, 1 or more.",
            );
            fits = false;
          }
          if (term.mode !== null && !isInput) {
            error(
              term.mode,
              `Only an input of the transition is written with \`${term.mode.text}\`.`,
            );
            fits = false;
          }
          if (!fits) {
            return [];
          }
          const arc = { placeId, weight: term.weight?.value ?? 1 };
          return [
            (isInput
              ? { ...arc, type: arcTypes[term.mode?.text ?? ""] ?? "standard" }
              : arc) as IsInput extends true ? InputArc : OutputArc,
          ];
        });
      };
      const inputArcs = arcsOf(true);
      const outputArcs = arcsOf(false);

      const rate = propertyOf(declaration, "rate");
      const guard = propertyOf(declaration, "guard");
      if (rate !== undefined && guard !== undefined) {
        error(
          guard.key,
          "A transition has a `rate` or a `guard`, and this one has both.",
        );
      }
      if (rate?.value?.kind === "number" && rate.value.value < 0) {
        error(rate.value, "A rate is a number, 0 or more.");
      }
      const logic = rate?.value ?? guard?.value;
      let lambdaCode = "return true;";
      if (logic?.kind === "code") {
        lambdaCode = logic.code;
      } else if (logic?.kind === "number") {
        lambdaCode = `return ${logic.text};`;
      }

      const kernel = valueOf(declaration, "kernel", "code");
      const typedOutputs = (declaration.arcs?.outputs ?? [])
        .map((term) => term.place.text)
        .filter((placeId) => dimensionsOf(placeId).length > 0);
      if (kernel === undefined && typedOutputs.length > 0) {
        content.push({
          from: declaration.name!.from,
          to: declaration.name!.to,
          severity: "error",
          message: `\`${id}\` puts tokens in ${listWords(typedOutputs)}, and a token there carries values: a \`kernel\` says what each new token holds.`,
        });
      }

      return {
        id,
        ...describe(declaration),
        inputArcs,
        outputArcs,
        lambdaType: rate === undefined ? "predicate" : "stochastic",
        lambdaCode,
        transitionKernelCode: kernel?.code ?? "",
        x: 0,
        y: 0,
      };
    },
  );

  // Expressions read the places, the parameters and the metrics of the text.
  const writtenMetrics = declared("metric").filter(
    ({ declaration }) => declaration.expression !== null,
  );
  const model: ExpressionModel = {
    ...expressionModelOfNet({ places, types, parameters }),
    metrics: writtenMetrics.map(({ declaration, id }) => ({
      name: id,
      expression: declaration.expression!.text,
    })),
  };
  const check = (
    declaration: DslExpressionDeclaration,
    target: ExpressionTarget,
  ) => {
    const { from, text } = declaration.expression!;
    const analysis = analyzeExpression(text, model, target);
    for (const diagnostic of analysis.diagnostics) {
      content.push({
        from: from + diagnostic.from,
        to: Math.max(from + diagnostic.to, from + diagnostic.from + 1),
        severity: "error",
        message: diagnostic.message,
      });
    }
    return analysis;
  };

  const metrics = writtenMetrics.map(({ declaration, id }): Metric => {
    const { lowered } = check(declaration, { kind: "metric", self: id });
    return {
      id,
      ...describe(declaration),
      code: writeMetricExpression(
        declaration.expression!.text,
        lowered?.kind === "metric" ? lowered.body : null,
        "",
      ),
    };
  });

  const constraints = declared("constraint").flatMap(
    ({ declaration, id }): ModelConstraint[] => {
      if (declaration.expression === null) {
        return [];
      }
      check(declaration, { kind: "constraint" });
      return [
        {
          id,
          ...describe(declaration),
          expression: declaration.expression.text,
        },
      ];
    },
  );

  /** The tokens of a place as the model keeps them: one row of values per token, in the order of the dimensions. */
  const rowsOf = (
    placeId: string,
    written: DslRows,
    dimensions: Color["elements"],
  ): TokenRow[] | null => {
    const problemsBefore = structure.length;
    const rows = written.rows.map((row): TokenRow => {
      for (const { key } of row.fields) {
        if (!dimensions.some((dimension) => dimension.id === key.text)) {
          error(
            key,
            `\`${key.text}\` is not a dimension of the tokens of \`${placeId}\`. They carry ${listWords(dimensions.map((dimension) => dimension.id))}.`,
          );
        }
      }
      return dimensions.map((dimension) => {
        const field = row.fields.find(({ key }) => key.text === dimension.id);
        if (field === undefined) {
          error(row, `This token has no \`${dimension.id}\`.`);
          return 0;
        }
        const { value } = field;
        const isNumber =
          dimension.type === "real" || dimension.type === "integer";
        const expected = isNumber
          ? "number"
          : dimension.type === "boolean"
            ? "boolean"
            : "text";
        if (
          value.kind !== expected ||
          (dimension.type === "integer" &&
            value.kind === "number" &&
            !Number.isInteger(value.value))
        ) {
          error(
            value,
            `\`${dimension.id}\` is of type ${typeNames[dimension.type]}: it takes a value such as ${exampleValues[dimension.type]}.`,
          );
        }
        return value.value;
      });
    });
    return structure.length === problemsBefore ? rows : null;
  };

  const scenarios = declared("scenario").map(
    ({ declaration, id }): Scenario => {
      const initialTokens = createUserKeyedRecord<string | TokenRow[]>();
      const parameterOverrides = createUserKeyedRecord<string>();
      const seen = new Set<string>();
      const set = ({ target, value }: DslAssignment): void => {
        const name = target.text;
        if (seen.has(name)) {
          error(target, `\`${name}\` is already set in this scenario.`);
          return;
        }
        seen.add(name);
        if (value === null) {
          return;
        }
        const parameter = parameterById.get(name);
        if (placeById.has(name)) {
          const dimensions = dimensionsOf(name);
          if (dimensions.length === 0) {
            if (
              value.kind !== "number" ||
              !Number.isInteger(value.value) ||
              value.value < 0
            ) {
              error(
                value,
                `\`${name}\` takes the number of tokens it starts with: a whole number, 0 or more.`,
              );
              return;
            }
            defineOwn(initialTokens, name, value.text);
            return;
          }
          if (value.kind !== "rows") {
            error(
              value,
              `A token of \`${name}\` carries values, so each one is written: \`${name} = [{ ${dimensions.map((dimension) => `${dimension.id}: ${exampleValues[dimension.type]}`).join(", ")} }]\`.`,
            );
            return;
          }
          const rows = rowsOf(name, value, dimensions);
          if (rows !== null) {
            defineOwn(initialTokens, name, rows);
          }
        } else if (parameter !== undefined) {
          if (
            value.kind === "rows" ||
            (parameter.type === "boolean") !== (value.kind === "boolean") ||
            (parameter.type === "integer" &&
              value.kind === "number" &&
              !Number.isInteger(value.value))
          ) {
            error(
              value,
              `\`${name}\` is a parameter of type ${parameter.type}, and this is not a value of that type.`,
            );
            return;
          }
          defineOwn(
            parameterOverrides,
            name,
            value.kind === "number" ? value.text : String(value.value),
          );
        } else {
          error(target, `No place and no parameter is called \`${name}\`.`);
        }
      };
      declaration.assignments.forEach(set);
      const name = valueOf(declaration, "name", "text");
      return {
        id,
        ...(name === undefined ? {} : { name: name.value }),
        ...describe(declaration),
        scenarioParameters: [],
        parameterOverrides,
        initialState: { type: "per_place", content: initialTokens },
      };
    },
  );

  const netLine = document.declarations.find(
    (declaration) => declaration.kind === "net",
  );
  const net: SDCPN = {
    ...(netLine ? describe(netLine) : {}),
    places,
    transitions,
    types,
    differentialEquations: [],
    parameters,
    ...(scenarios.length > 0 ? { scenarios } : {}),
    ...(metrics.length > 0 ? { metrics } : {}),
    ...(constraints.length > 0 ? { constraints } : {}),
  };

  return { net, model, structure, content };
};
