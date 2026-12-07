---
layer: core.dsl
role: A net written as text, with its parser, the net it builds, its checks, its completion and its Monaco grammar
---

# The net DSL

A net written as text: one declaration per object, in a `.petrinaut` file.

```petrinaut
net "Coffee counter"

parameter service_rate = 0.5

place Waiting {
  capacity 10
}
place Baristas
place Served

transition Serve {
  Waiting, Baristas -> Served, Baristas
  rate { return parameters.service_rate; }
}

metric QueueLength = Waiting
constraint QueueStaysShort = ALWAYS(Waiting <= 8)

scenario MorningRush {
  Waiting = 6
  Baristas = 2
}
```

This layer is experimental. The package publishes it as `@hashintel/petrinaut-core/dsl`. The main entry does not export it, and no other layer of Core imports it. The `/dsl` page of the website is its one reader.

## One rule

The line of a declaration carries what the object cannot do without: its keyword, its ID, and for a parameter, a metric and a constraint its value. Everything optional goes in a block after the line, one property per line, and a declaration with nothing optional has no block. The block opens on the line of its declaration, or on the next one.

```petrinaut
place Buffer

place BufferWithCapacity {
  capacity 2
}
```

A token type is the one declaration whose block holds something else: the dimensions of its tokens, one per line. Its properties stand in square brackets after its ID.

```petrinaut
type Signal

type Ticket [color: #f59e0b] {
  age: Real
  urgent: Boolean
}
```

## Declarations

| Declaration  | Line                                         | Block                                              |
| ------------ | -------------------------------------------- | -------------------------------------------------- |
| `net`        | `net "Title"`                                | `description`                                      |
| `type`       | `type Ticket [color: #f59e0b]`               | its dimensions, as `age: Real`                     |
| `parameter`  | `parameter rate = 0.5`                       | `type`, `name`                                     |
| `place`      | `place Inbox`                                | `type`, `capacity`, `description`                  |
| `transition` | `transition Serve`                           | the arcs, `rate`, `guard`, `kernel`, `description` |
| `metric`     | `metric Backlog = Inbox + InProgress`        | `description`                                      |
| `constraint` | `constraint Bounded = ALWAYS(Backlog <= 20)` | `description`                                      |
| `scenario`   | `scenario Monday`                            | `name`, `description`, what it sets                |

An ID follows the rules of [`validation/`](../validation/README.md): PascalCase for everything but a parameter and a dimension, which are snake_case. A text is in double quotes. `//` starts a comment.

**Token types.** The block lists the dimensions of a token, each `name: Type`, with the types `Real`, `Integer`, `Boolean`, `Uuid` and `String`. Two dimensions on one line take a comma between them. The properties `color` and `description` stand in square brackets after the ID, each `key: value`, with a comma between two. The brackets close on the line they open on. A color is written `#rrggbb`, and a type with none takes one from a fixed list.

**Parameters.** `true` or `false` makes a `Boolean` parameter and a number a `Real` one. `type Integer` in the block says otherwise. `name` is the label readers see, and it is the ID where the block gives none.

**Transitions.** One line of the block is the arcs: `Inputs -> Outputs`, places separated by commas. A number before a place is the weight of its arc. `read` or `inhibit` before an input makes a read arc or an inhibitor arc. `-> Out` is a source and `In ->` a sink.

`rate` takes a number, 0 or more, or a TypeScript function body, and makes the transition stochastic. `guard` takes a function body that returns a condition. A transition with neither fires as soon as it is enabled. `kernel` is the function body that returns the tokens of the output places, and a transition needs one where an output place has a token type with dimensions. The bodies are the ones the editor's code panels hold: they read `parameters` and `input`.

**Metrics and constraints.** What follows `=` is an expression of the [expression language](../expression/README.md), to the end of the line. It goes on past the line while a parenthesis is open, up to a blank line or a line that opens a declaration, and a line inside the parentheses can end with a comment. A metric written in TypeScript cannot be written here.

**Scenarios.** A line `Name = value` sets what the run starts with. A PascalCase name is a place: a number of tokens, or for a place whose tokens carry values the tokens themselves, as `[{ age: 4, urgent: true }]`. A snake_case name is a parameter, and the value replaces its default.

## Grammar

```ebnf
file        = { declaration } ;
declaration = net | type | parameter | place | transition | metric | constraint | scenario ;
net         = "net" , [ text ] , [ block ] ;
type        = "type" , id , [ brackets ] , [ "{" , { dimension , [ "," ] } , "}" ] ;
brackets    = "[" , [ setting , { "," , setting } ] , "]" ;
setting     = key , ":" , ( text | color ) ;
dimension   = id , ":" , ( "Real" | "Integer" | "Boolean" | "Uuid" | "String" ) ;
color       = "#" , 6 * hex digit ;
parameter   = "parameter" , id , "=" , ( number | boolean ) , [ block ] ;
place       = "place" , id , [ block ] ;
transition  = "transition" , id , [ "{" , { arcs | property } , "}" ] ;
arcs        = [ input , { "," , input } ] , "->" , [ output , { "," , output } ] ;
input       = [ "read" | "inhibit" ] , [ integer ] , id ;
output      = [ integer ] , id ;
metric      = "metric" , id , "=" , expression , [ block ] ;
constraint  = "constraint" , id , "=" , expression , [ block ] ;
scenario    = "scenario" , id , [ "{" , { assignment | property } , "}" ] ;
assignment  = id , "=" , ( number | boolean | tokens ) ;
tokens      = "[" , { "{" , id , ":" , value , { "," , id , ":" , value } , "}" , [ "," ] } , "]" ;
block       = "{" , { property } , "}" ;
property    = key , ( text | number | id | body ) ;
body        = "{" , TypeScript function body , "}" ;
```

`dslProperties` in `syntax.ts` lists the properties of each declaration with the form of their values. The parser, the completion and the grammar for Monaco read that one table.

## What a text builds

`analyzeDsl(text)` parses the text, builds the net and checks it. It answers with the tree, the diagnostics in the order of the text, the title of the `net` line and the net. It answers for any text: one nested deeper than the parser can follow gets one diagnostic and no net.

The net is `null` while the text cannot be read as one: a line does not parse, an ID is not an ID of its kind or is declared twice, an arc names a place nothing declares, a value is of the wrong type. A host that shows the net keeps the last one it got.

Two kinds of diagnostic leave the net standing, so the editor can show it: an expression that does not check, and a transition that needs a `kernel` and has none. A metric whose expression does not check is written with the body `return 0;`.

The text says nothing of the drawing. Every place and transition is at `x: 0, y: 0`, and the host lays the net out.

## Interface

`src/dsl.ts` is the entry. It exports:

| Name                                                              | What it is                                                                                                    |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `analyzeDsl`                                                      | The tree, the net and the diagnostics of a text                                                               |
| `completeDsl`                                                     | What can be written at an offset: keywords, properties, IDs, and inside an expression its names and functions |
| `dslMonarchLanguage`, `dslLanguageConfiguration`, `dslLanguageId` | The language for Monaco, as plain data                                                                        |
| `dslExamples`                                                     | Nets written in the DSL, which the tests compile                                                              |
| `dslFileExtension`                                                | `.petrinaut`                                                                                                  |

A snippet of a completion is in the snippet syntax of the Language Server Protocol. Core does not load Monaco: the host registers the grammar, with Monaco's TypeScript language for the function bodies. The grammar names its tokens with the names Monaco's stock themes colour, such as `keyword`, `key`, `type` and `variable`, so the host defines no theme rule.

| File           | Role                                                                                               |
| -------------- | -------------------------------------------------------------------------------------------------- |
| `syntax.ts`    | The keywords, the properties of each block, and the tree                                           |
| `parse.ts`     | The parser. It reads past what it cannot read, so the tree serves completion in a text being typed |
| `build-net.ts` | The net of a tree, with the checks on IDs, names and values                                        |
| `analyze.ts`   | `analyzeDsl`                                                                                       |
| `complete.ts`  | `completeDsl`                                                                                      |
| `language.ts`  | The Monarch grammar and the language configuration                                                 |
| `examples.ts`  | The examples                                                                                       |

## Stages

The language grows one stage at a time. Each stage is usable alone.

1. **Now.** Flat nets: token types, parameters, places, transitions with rates, guards and kernels, metrics and constraints as expressions, scenarios that set tokens and parameters. Syntax, IDs, names, values and expressions are checked in the text.
2. **Function bodies checked in the text.** Today the editor that shows the net reports an error in a `rate`, a `guard` or a `kernel`. Marking it in the text needs that check and a map from a body to its lines. The check is the TypeScript compiler: behind this entry in a worker, or the diagnostics of the editor that shows the net.
3. **A printer.** A net written back as text, so a net drawn in the editor opens in the DSL and a text keeps its comments on a round trip.
4. **Dynamics.** Differential equations, and the equations of a place.
5. **Composition.** Components, their ports, instances and fusions, and imports of a library.
6. **The rest of a scenario.** Scenario parameters and an initial state computed by code.

Rates and guards as expressions wait on the expression language: it lowers to a metric and to a constraint only.
