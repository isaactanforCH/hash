/**
 * Nets written in the DSL by hand: what a host offers to load, and the
 * reference for what the language reads. Their test parses, checks and
 * compiles each one.
 */

export type DslExample = {
  id: string;
  title: string;
  description: string;
  text: string;
};

const epidemic = `net "SIR epidemic" {
  description "People move from susceptible to infected to recovered."
}

parameter infection_rate = 0.3
parameter recovery_rate = 0.1 {
  name "Recovery rate"
}

place Susceptible
place Infected
place Recovered

// Contact between one susceptible and one infected person infects the first.
transition Infection {
  Susceptible, Infected -> 2 Infected
  rate {
    return parameters.infection_rate * input.Susceptible.count * input.Infected.count / 1000;
  }
}

transition Recovery {
  Infected -> Recovered
  rate { return parameters.recovery_rate * input.Infected.count; }
}

metric Population = Susceptible + Infected + Recovered
metric InfectedShare = ROUND(RATIO(Infected, Population) * 100) {
  description "Percent of the population infected."
}

constraint OutbreakContained = ALWAYS(Infected < 500)
constraint EpidemicEnds = EVENTUALLY(Infected == 0)

scenario SmallOutbreak {
  name "Small outbreak"
  Susceptible = 990
  Infected = 10
}

scenario FastSpread {
  name "Fast spread"
  Susceptible = 950
  Infected = 50
  infection_rate = 0.6
}
`;

const coffeeCounter = `net "Coffee counter"

parameter arrival_rate = 1.2
parameter service_rate = 0.5

// Ten customers at most: past that, newcomers walk away.
place Waiting {
  capacity 10
  description "Customers waiting to order."
}
place Baristas
place Serving
place Served

transition Arrive {
  -> Waiting
  rate { return parameters.arrival_rate; }
}

// Taking an order is quick: a free barista picks up the next customer.
transition Begin {
  Waiting, Baristas -> Serving
  rate 20
}

transition Finish {
  Serving -> Served, Baristas
  rate { return parameters.service_rate; }
}

metric QueueLength = Waiting
metric BusyShare = RATIO(Serving, Serving + Baristas)

constraint QueueStaysShort = ALWAYS(Waiting <= 8)

scenario MorningRush {
  name "Morning rush"
  Waiting = 6
  Baristas = 2
}
`;

const supportDesk = `net "Support desk"

// A token type says what each token carries.
type Ticket [color: #f59e0b] {
  age: Real
  urgent: Boolean
}

parameter arrival_rate = 2
parameter handling_rate = 1.5

place Inbox {
  type Ticket
  description "Tickets nobody has picked up yet."
}
place Agents
place InProgress {
  type Ticket
}
place Closed

transition Arrive {
  -> Inbox
  rate { return parameters.arrival_rate; }
  kernel {
    return { Inbox: [{ age: 0, urgent: false }] };
  }
}

// An agent takes a ticket, and the ticket keeps what it carries.
transition PickUp {
  Inbox, Agents -> InProgress
  rate 10
  kernel {
    return { InProgress: [input.Inbox[0]] };
  }
}

transition Close {
  InProgress -> Closed, Agents
  rate { return parameters.handling_rate; }
}

metric Backlog = Inbox + InProgress
metric UrgentWaiting = FILTER(Inbox, .urgent).count
metric OldestTicket = MAX(Inbox, .age)

constraint BacklogBounded = ALWAYS(Backlog <= 20)

scenario Monday {
  Agents = 3
  Inbox = [
    { age: 4, urgent: true },
    { age: 1, urgent: false },
  ]
}
`;

export const dslExamples: readonly DslExample[] = [
  {
    id: "epidemic",
    title: "SIR epidemic",
    description:
      "Places, two transitions with rates, metrics, constraints and scenarios.",
    text: epidemic,
  },
  {
    id: "coffee-counter",
    title: "Coffee counter",
    description: "A queue with a capacity, served by two baristas.",
    text: coffeeCounter,
  },
  {
    id: "support-desk",
    title: "Support desk",
    description:
      "Tokens that carry values: a token type, kernels and metrics over attributes.",
    text: supportDesk,
  },
];
