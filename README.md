# S3 Code

A local TanStack Start workspace with project-scoped chat history and an integrated terminal.

## Run locally

Use Node.js 22.12 or newer.

```sh
npm ci
npm run dev
```

Open the loopback URL printed by Vite. Use **New chat** to start a conversation and the plus button beside **Projects** to organize chats. Project names and conversations are saved in this browser.

## Connect a model

The default provider is Ollama at `http://127.0.0.1:11434/v1`. Install Ollama, start it, and download the default model with `ollama pull qwen2.5-coder:7b`. For another OpenAI-compatible provider, copy `.env.example` to `.env`, set `AI_BASE_URL` and `AI_MODEL`, and supply `AI_API_KEY` if required. Restart the app after editing `.env`.

## Use ChatGPT with Codex

In a new chat, select **Codex** from the provider menu. If Codex already has a ChatGPT login for your local OS account, the app reuses it. Otherwise, select **Sign in with ChatGPT** and complete the Codex sign-in in the browser that opens. When the composer shows **ChatGPT connected**, send a message. The **Model endpoint** option uses the provider configured above.

Codex runs through the Agent Client Protocol (ACP) in read-only mode. Codex manages its own sign-in credentials on the machine running S3 Code, and usage follows the connected account’s Codex limits. This is a single-user local integration. ChatGPT sign-in connects the Codex provider without creating an S3 Code account.

## Open the terminal

Select **Terminal** in the top bar. The drawer starts your local shell in the server's working directory. Projects group conversations, so switching projects does not change the shell's starting directory. Closing the drawer ends the session. The server binds to loopback by default because the shell runs with the permissions of the user who started the app.

## Build and verify

```sh
npm run typecheck
npm run build
npm run preview
```
