import { renderAgentSetupPromptMarkdown, resolveSetupContext } from "../../../lib/agent-setup";

export async function GET(request: Request) {
  const ctx = resolveSetupContext(request.url);
  const body = renderAgentSetupPromptMarkdown(ctx);

  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}
