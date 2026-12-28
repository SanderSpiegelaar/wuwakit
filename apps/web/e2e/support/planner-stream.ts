export function stream(ref: string, interrupted = false) {
  const farming = ref.startsWith("budget");
  const content = JSON.stringify({
    elements: farming
      ? [
          { upgrade: "budget.schedule[1]", reasons: [ref] },
          { upgrade: "budget.schedule[7]", reasons: ["Gain 87%"] },
        ]
      : [
          {
            candidate: "topUnrolledEchoCandidates[1]",
            action: "keep",
            reasons: [ref],
          },
        ],
  });
  return completion(content, interrupted);
}

export function completion(content: string, interrupted = false) {
  const chunk = {
    id: "m",
    object: "chat.completion.chunk",
    created: 1,
    model: "mock",
    choices: [
      {
        index: 0,
        delta: {
          role: "assistant",
          content: interrupted ? content.slice(0, -5) : content,
        },
        finish_reason: interrupted ? "length" : "stop",
      },
    ],
  };
  return `data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`;
}
