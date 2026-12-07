import { fromThreadMessageLike } from "@assistant-ui/react";
import { describe, expect, test } from "vitest";

import { browserResultMetadataKey } from "../../client-tools/browser-tool-result";
import { toThreadMessages } from "./to-thread-messages";

import type {
  ConversationAssistantMessage,
  ConversationMessage,
  ConversationView,
} from "../../client/conversation/conversation-view";

const viewOf = (
  messages: readonly ConversationMessage[],
  calls: ConversationView["calls"] = {},
): ConversationView => ({
  messages,
  isRunning: false,
  stopPending: false,
  mayStop: false,
  calls,
  outOfDate: false,
  notice: undefined,
});

const assistant = (
  status: ConversationAssistantMessage["status"],
  parts: ConversationAssistantMessage["parts"],
): ConversationAssistantMessage => ({
  id: "a1",
  role: "assistant",
  status,
  parts,
});

const toolPart = {
  type: "tool-setNetTitle",
  toolCallId: "t1",
  state: "input-available",
  input: { title: "Net" },
} as const satisfies ConversationAssistantMessage["parts"][number];

const only = (view: ConversationView) => {
  const [message] = toThreadMessages(view);
  if (message === undefined || typeof message.content === "string") {
    throw new Error("expected one message with parts");
  }
  return { ...message, content: message.content };
};

describe("message statuses", () => {
  test("a stopped message is incomplete with cancelled", () => {
    expect(
      only(viewOf([assistant({ type: "incomplete", reason: "cancelled" }, [])]))
        .status,
    ).toEqual({ type: "incomplete", reason: "cancelled" });
  });

  test("a failed message is incomplete with error", () => {
    expect(
      only(viewOf([assistant({ type: "incomplete", reason: "error" }, [])]))
        .status,
    ).toEqual({ type: "incomplete", reason: "error" });
  });

  test("no reply is complete and marked in metadata.custom", () => {
    const message = only(
      viewOf([assistant({ type: "complete", noReply: true }, [])]),
    );
    expect(message.status).toEqual({ type: "complete", reason: "stop" });
    expect(message.metadata?.custom).toEqual({ noReply: true });
  });

  test("a running message with a call awaiting consent requires action", () => {
    expect(
      only(
        viewOf([assistant({ type: "running" }, [toolPart])], {
          t1: {
            status: "awaiting-consent",
            approval: { options: ["allow-once", "reject-once"] },
          },
        }),
      ).status,
    ).toEqual({ type: "requires-action", reason: "tool-calls" });
  });

  test("a running message whose call is running is running", () => {
    expect(
      only(
        viewOf([assistant({ type: "running" }, [toolPart])], {
          t1: { status: "running" },
        }),
      ).status,
    ).toEqual({ type: "running" });
  });

  test("a user message has no status and carries its send state", () => {
    const message = only(
      viewOf([
        {
          id: "u1",
          role: "user",
          sendState: "unconfirmed",
          metadata: { ledgerComments: true },
          parts: [{ type: "text", text: "hi" }],
        },
      ]),
    );
    expect(message.status).toBeUndefined();
    expect(message.metadata?.custom).toEqual({
      ledgerComments: true,
      sendState: "unconfirmed",
    });
  });

  test("a system note is one text part with no status, as assistant-ui requires", () => {
    const [message] = toThreadMessages(
      viewOf([
        {
          id: "note",
          role: "system",
          metadata: { source: "voice" },
          parts: [
            { type: "text", text: "Short interview" },
            { type: "text", text: "Ask less" },
          ],
        },
      ]),
    );
    expect(message).toEqual({
      id: "note",
      role: "system",
      content: [{ type: "text", text: "Short interview\nAsk less" }],
      metadata: { custom: { source: "voice" } },
    });
    // assistant-ui throws for a system message without exactly one text part.
    expect(
      fromThreadMessageLike(message!, "fallback", {
        type: "complete",
        reason: "stop",
      }),
    ).toMatchObject({
      role: "system",
      content: [{ text: "Short interview\nAsk less" }],
    });
  });

  test("a system note without text is one empty text part", () => {
    const [message] = toThreadMessages(
      viewOf([{ id: "note", role: "system", parts: [] }]),
    );
    expect(message?.content).toEqual([{ type: "text", text: "" }]);
  });

  test("an assistant message with no parts keeps its explicit status", () => {
    const [message] = toThreadMessages(
      viewOf([assistant({ type: "incomplete", reason: "cancelled" }, [])]),
    );
    expect(
      fromThreadMessageLike(message!, "fallback", { type: "running" }),
    ).toMatchObject({
      role: "assistant",
      content: [],
      status: { type: "incomplete", reason: "cancelled" },
    });
  });
});

describe("the positional rule", () => {
  test("text with a later part is complete while the message runs", () => {
    const { content } = only(
      viewOf([
        assistant({ type: "running" }, [
          { type: "text", text: "Done.", state: "streaming" },
          { ...toolPart, state: "input-streaming", input: { title: "N" } },
        ]),
      ]),
    );
    expect(content[0]).toMatchObject({
      type: "text",
      status: { type: "complete" },
    });
    expect(content[1]).toMatchObject({
      type: "tool-call",
      args: { title: "N" },
    });
  });

  test("a step boundary finishes the text before any part of the next step arrives", () => {
    const { content } = only(
      viewOf([
        assistant({ type: "running" }, [
          { type: "step-start" },
          { type: "text", text: "Done.", state: "streaming" },
          { type: "step-start" },
        ]),
      ]),
    );
    expect(content).toEqual([
      { type: "text", text: "Done.", status: { type: "complete" } },
    ]);
  });

  test("the last text part of a running message is running", () => {
    const { content } = only(
      viewOf([
        assistant({ type: "running" }, [
          toolPart,
          { type: "text", text: "Writ", state: "streaming" },
        ]),
      ]),
    );
    expect(content[1]).toMatchObject({ status: { type: "running" } });
  });

  test("the last text part of an incomplete message takes its reason", () => {
    const lastOf = (reason: "cancelled" | "error") =>
      only(
        viewOf([
          assistant({ type: "incomplete", reason }, [
            { type: "text", text: "Hal", state: "streaming" },
          ]),
        ]),
      ).content[0];
    expect(lastOf("cancelled")).toMatchObject({
      status: { type: "incomplete", reason: "cancelled" },
    });
    expect(lastOf("error")).toMatchObject({
      status: { type: "incomplete", reason: "error" },
    });
  });

  test("the last text part of a message that requires action is running", () => {
    const { content } = only(
      viewOf(
        [
          assistant({ type: "running" }, [
            toolPart,
            { type: "text", text: "Approve?", state: "streaming" },
          ]),
        ],
        {
          t1: {
            status: "awaiting-consent",
            approval: { options: ["allow-once", "reject-once"] },
          },
        },
      ),
    );
    expect(content[1]).toMatchObject({ status: { type: "running" } });
  });

  test("reasoning follows the same rule", () => {
    const { content } = only(
      viewOf([
        assistant({ type: "running" }, [
          { type: "reasoning", text: "a", state: "streaming" },
          { type: "text", text: "b", state: "streaming" },
          { type: "reasoning", text: "c", state: "streaming" },
        ]),
      ]),
    );
    expect(content.map((part) => "status" in part && part.status)).toEqual([
      { type: "complete" },
      { type: "complete" },
      { type: "running" },
    ]);
  });
});

describe("tool calls", () => {
  test("offers allow-always only where the view does", () => {
    const approvalOf = (
      options: ("allow-once" | "allow-always" | "reject-once")[],
    ) =>
      only(
        viewOf([assistant({ type: "running" }, [toolPart])], {
          t1: { status: "awaiting-consent", approval: { options } },
        }),
      ).content[0];
    expect(
      approvalOf(["allow-once", "allow-always", "reject-once"]),
    ).toMatchObject({
      approval: {
        id: "t1",
        options: [
          { id: "allow-once", kind: "allow-once" },
          { id: "allow-always", kind: "allow-always" },
          { id: "reject-once", kind: "reject-once" },
        ],
      },
    });
    expect(approvalOf(["allow-once", "reject-once"])).toMatchObject({
      approval: {
        options: [
          { id: "allow-once", kind: "allow-once" },
          { id: "reject-once", kind: "reject-once" },
        ],
      },
    });
  });

  test("carries a result, an error and no approval once settled", () => {
    const { content } = only(
      viewOf(
        [
          assistant({ type: "complete" }, [
            {
              ...toolPart,
              state: "output-available",
              output: { applied: false, reason: "declined" },
            },
            {
              ...toolPart,
              toolCallId: "t2",
              state: "output-error",
              errorText: "boom",
            },
          ]),
        ],
        { t1: { status: "done" }, t2: { status: "failed" } },
      ),
    );
    expect(content[0]).toEqual({
      type: "tool-call",
      toolCallId: "t1",
      toolName: "setNetTitle",
      args: { title: "Net" },
      result: { applied: false, reason: "declined" },
    });
    expect(content[1]).toMatchObject({ result: "boom", isError: true });
    expect(content[1]).not.toHaveProperty("approval");
  });

  test("a browser result's metadata becomes the part's artifact, beside the bare result", () => {
    const metadata = { documentRevision: { before: "r1" }, marker: "kept" };
    const { content } = only(
      viewOf(
        [
          assistant({ type: "complete" }, [
            {
              type: "dynamic-tool",
              toolName: "readNet",
              toolCallId: "t1",
              state: "output-available",
              input: {},
              // As Brunch's adapter maps a settled browser result.
              output: { places: 3, [browserResultMetadataKey]: metadata },
            },
          ]),
        ],
        { t1: { status: "done" } },
      ),
    );
    expect(content[0]).toEqual({
      type: "tool-call",
      toolCallId: "t1",
      toolName: "readNet",
      args: {},
      result: { places: 3 },
      artifact: metadata,
    });
  });

  test("a denied call reads as an error result with no approval", () => {
    const { content } = only(
      viewOf(
        [
          assistant({ type: "complete" }, [
            {
              ...toolPart,
              state: "output-denied",
              approval: { id: "ap1", approved: false, reason: "no" },
            },
          ]),
        ],
        {
          t1: {
            status: "awaiting-consent",
            approval: { options: ["allow-once", "reject-once"] },
          },
        },
      ),
    );
    expect(content[0]).toEqual({
      type: "tool-call",
      toolCallId: "t1",
      toolName: "setNetTitle",
      args: { title: "Net" },
      result: "Tool call denied",
      isError: true,
    });
  });

  test("maps a data part by name", () => {
    const { content } = only(
      viewOf([
        assistant({ type: "complete" }, [
          { type: "data-chart", id: "c1", data: { points: [1] } },
        ]),
      ]),
    );
    expect(content[0]).toEqual({
      type: "data",
      name: "chart",
      id: "c1",
      data: { points: [1] },
    });
  });
});

describe("caching", () => {
  test("reuses a message until it or its calls change", () => {
    const message = assistant({ type: "running" }, [toolPart]);
    const first = toThreadMessages(
      viewOf([message], { t1: { status: "running" } }),
    );
    const calls = { t1: { status: "running" } } as const;
    const second = toThreadMessages(viewOf([message], calls));
    expect(second[0]).not.toBe(first[0]);
    expect(toThreadMessages(viewOf([message], calls))[0]).toBe(second[0]);
  });
});
