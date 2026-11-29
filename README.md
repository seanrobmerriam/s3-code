# S3 Code

S3 Code is a local coding workspace built with TanStack Start. It provides project-scoped chat, a file browser and editor, and an integrated terminal.

## Screenshots

![A Codex conversation with project and chat navigation](docs/screenshots/codex-chat.png)

<details>
<summary>New chat, files, editor, and terminal</summary>

![The new-chat composer with its provider selector and prompt suggestions](docs/screenshots/new-chat.png)

![The Files drawer showing the workspace directory tree](docs/screenshots/file-tree.png)

![The Files drawer context menu with editor, reveal, rename, and delete actions](docs/screenshots/file-actions.png)

![The text editor with the example environment configuration open](docs/screenshots/file-editor.png)

![The integrated terminal showing a directory listing](docs/screenshots/terminal.png)

</details>

## Run locally

Use Node.js 22.12 or newer.

```sh
npm ci
npm run dev
```

Open the loopback URL printed by Vite. The server uses the directory you launch it from as the filesystem and terminal workspace. Run the app as a single-user local service because its terminal runs with the permissions of the OS user who started it.

## Projects and chat

Create projects with the plus button beside **Projects**. Use **New chat** to start a conversation in the selected project. The sidebar context menu lets you rename or move a chat and set a project's default provider. Project and chat selections are encoded in the URL so Back, Forward, and reload can restore them in the same browser.

Projects and conversations are stored in IndexedDB through TanStack DB. On first load, the app validates and imports history from the previous `localStorage` format if present. It keeps the original data as a recovery copy. Data belongs to the browser profile and loopback origin, including the port, so use the same URL to reopen your history.

### Model endpoint

The **Model endpoint** option uses Ollama at `http://127.0.0.1:11434/v1` with `qwen2.5-coder:7b`. Install and start Ollama, then run `ollama pull qwen2.5-coder:7b`. For another OpenAI-compatible provider, copy `.env.example` to `.env`, set `AI_BASE_URL` and `AI_MODEL`, and supply `AI_API_KEY` if required. Restart S3 Code after editing `.env`.

### Codex with ChatGPT

**Codex** is the default provider for new chats. It uses your ChatGPT subscription through Codex. If Codex already has a ChatGPT login for your local OS account, the app reuses it. Otherwise, select **Sign in with ChatGPT**, complete sign-in in the browser that opens, and wait for **ChatGPT connected** before sending a message.

Codex runs in read-only mode through the Agent Client Protocol. Codex manages its credentials on the machine running S3 Code, and usage follows the account's Codex limits. Signing in connects the provider to the local app.

## Files and terminal

- **Files** opens a tree with file editing, rename, move to trash, reveal in the system file explorer, and open-terminal actions. **File details** opens a directory table with URL-backed folder, filter, and sort settings.
- The editor supports UTF-8 text files up to 2 MB. Saves check the file version. If another process changed the file, the editor keeps the local draft and reports the conflict.
- **Terminal** opens the local shell at the server's working directory. To start in a subfolder, use the folder's terminal action from the file tree. Closing the terminal drawer ends the session.

## TanStack feature map

| Library | Where to look |
| --- | --- |
| Start | Typed server functions and local-request middleware in [workspace.functions.ts](src/workspace.functions.ts). Chat and terminal streaming routes in [routes](src/routes). |
| Router | Zod-validated URL state and the directory prefetch loader in [files.tsx](src/routes/files.tsx). |
| Query | Shared directory and editor caches, provider status, mutations, and a hydrated capabilities query in [workspace.queries.ts](src/workspace.queries.ts) and [router.tsx](src/router.tsx). |
| DB | IndexedDB migration and atomic project and chat changes in [workspace.collections.ts](src/workspace.collections.ts). Live updates in [use-workspace.ts](src/use-workspace.ts). |
| Store | Workspace-scoped drawers and in-progress chat reply state in [workspace.tsx](src/components/workspace.tsx). |
| Table | Sorting and filename filtering in [files-table.tsx](src/components/files-table.tsx). |
| Form | Zod-backed project and file dialogs in [components](src/components). |

When you navigate to File details, Router validates the directory search parameter, then the loader prefetches that directory into Query through a Start server function. The table subscribes to the same query options. Direct requests render the shell and load the directory after hydration. Only public workspace capabilities are prefetched into the server-rendered shell.

## Expo mobile app

The [Expo app](apps/mobile) is a native workspace for iOS and Android. It uses Tabler's React Native icons and saves project names on the device. Chat, Codex sign-in, file editing, and the terminal are currently available in the web workspace.

```sh
cd apps/mobile
npm ci
npm start
```

Open the project in a compatible Expo Go client, or use `npm run ios` or `npm run android` with the corresponding simulator or emulator. `npm run bundle` exports the JavaScript bundles for both platforms.

The included [Expo Build profiles](apps/mobile/eas.json) support an Android preview APK and an iOS Simulator build. Run these commands from `apps/mobile` with an Expo account.

```sh
npx eas-cli@latest build --platform android --profile preview
npx eas-cli@latest build --platform ios --profile simulator
```

## Build and verify

```sh
npm test
npm run typecheck
npm run build
npm run preview
```

The preview server prints its own loopback URL. Use that URL to check the production build.
