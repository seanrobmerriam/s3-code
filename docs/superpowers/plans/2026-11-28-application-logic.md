# S3 Code Application Logic Implementation Plan

**Goal**  
Make S3 Code a type-safe local workspace and demonstrate TanStack features through working product flows.

**Architecture**  
TanStack Start renders the shell and exposes typed server functions for ordinary app calls. Browser-owned projects and conversations load after hydration through TanStack DB. The local Node process owns filesystem access, provider credentials, and terminal sessions. Start server routes carry the chat and terminal streams.

**Scope**  
The existing workspace UI and local, single-user deployment described in the [README](../../../README.md) are the baseline. Add a file details view alongside the existing tree and preserve the editor, chat, and terminal flows. Use Node.js 22.12 or newer. Add dependencies in the phase that uses them and verify the selected versions against Start and Router before relying on version-specific APIs.

## Library ownership

| Library | Product use | Showcase feature |
| --- | --- | --- |
| TanStack Start | SSR workspace shell, filesystem and account operations, chat and terminal HTTP streams | Server functions, request middleware, server routes, SSR and hydration |
| TanStack Router | Workspace route, Files view, active project and chat selection, file filters and sorting | Zod search validation, loader dependencies, typed links, pending and error states |
| TanStack Query | Filesystem listings and editor snapshots, provider status, save and rename mutations | Shared query options, loader prefetch, SSR integration, targeted invalidation |
| TanStack DB | Projects and chat history in browser IndexedDB | Live queries, optimistic edits, durable transactions, cross-tab updates |
| TanStack Store | Shared drawer state and transient active chat run state | Scoped store and selector subscriptions |
| TanStack Table | Files details view for the current directory | Typed columns, sorting, filtering, and controlled selection |
| TanStack Form | Project creation and rename, chat rename, and file rename | Shared Zod rules, field errors, typed submissions |

Router owns navigational state. Query owns cached server reads. DB owns durable browser records. Store owns shared transient state. React component state remains suitable for single-component drafts and focus behavior.

## 1. Establish runtime contracts

**Files**  
Create `src/contracts/{workspace,files,chat,terminal,codex}.ts` and colocated contract tests. Update `package.json`, the lockfile, and the current client and server boundary modules.

- [ ] Add Zod and a focused test runner. Define shared schemas for projects, chats, messages, providers, the v1 workspace snapshot, URL search, paths, file DTOs, account status, and application errors. Infer exported types with `z.input` or `z.output` where they differ.
- [ ] Keep legacy IDs and optional provider values valid. Add discriminated contracts for file commands and terminal commands. Preserve the existing path rules, editor byte limit, and terminal limits. Validate runtime input before filesystem, provider, or process work.
- [ ] Define an expected failure result for server functions with stable codes for validation, forbidden access, unavailable resources, conflicts, and provider failures. Let unexpected failures reach the existing error boundary with sensitive details kept server-side.
- [ ] Verify that a valid v1 snapshot round-trips, malformed snapshots surface a recoverable error, each invalid command is rejected, and known file versions survive the contract unchanged.

## 2. Add typed server functions and Query

**Files**  
Create `src/workspace.functions.ts` and `src/workspace.queries.ts`. Update `src/router.tsx`, `src/local.server.ts`, `src/files.server.ts`, `src/codex.server.ts`, `src/components/codex-account.tsx`, and the file UI components.

- [ ] Extract service functions from HTTP handlers and introduce GET server functions `listDirectory`, `readFile`, and `getCodexStatus`. Add POST server functions `saveFile`, `renameEntry`, `deleteEntry`, `revealEntry`, and `signInToCodex`. Use shared schemas in Start validators and keep Node-only imports in server modules. Keep compatibility handlers during the cutover and remove them after all in-app callers migrate.
- [ ] Apply Start middleware to the new entry points with equivalent local access enforcement. Keep loopback binding, preserve server-side path containment and write-version checks, and keep file contents and provider credentials out of initial HTML. Test the request policy for document requests, same-origin RPC, and rejected origins before enabling loader calls to privileged operations.
- [ ] Add `@tanstack/react-query` and `@tanstack/react-router-ssr-query`. Create a QueryClient inside the router factory and wire the official Router integration. Define common query options keyed by path segments and operation. Use mutation hooks and invalidate the affected editor and directory keys after successful writes. Preserve the unsaved editor draft on version conflict and require an explicit retry for user-triggered effects.
- [ ] Verify listing, open, save, rename, and trash against a temporary workspace. Verify a stale save leaves the file and draft intact, and that two independent router instances have isolated caches. Exercise Codex status and sign-in with a stub at the existing provider boundary.

## 3. Persist projects and chats with TanStack DB

**Files**  
Create `src/workspace.collections.ts` and `src/workspace.migration.ts`. Update the state wiring in `src/routes/index.tsx` and `src/components/sidebar-actions.tsx`.

- [ ] Add `@tanstack/react-db` and the compatible IndexedDB collection primitives. Initialize collections once per browser workspace after hydration. Use project rows and chat rows with stable IDs and explicit ordering in one IndexedDB object store so multi-row workspace mutations can commit atomically. Keep completed conversation messages nested in their chat. Persist the user message before opening the stream. Keep active response text in memory and commit the resulting assistant message at completion or interruption when the chat still exists.
- [ ] Use live queries for the project list, per-project chat list, and selected conversation. Use optimistic collection mutations for rename and move, and await settlement before confirming a write. Move a chat by updating its project ID in a single row. Preserve the current project-delete behavior of moving its chats to the first remaining project, or to a newly created Workspace project if none remain. Use a single collection transaction for project deletion and chat reassignment. Coordinate cross-tab writes and verify the destination still exists against durable state before moving a chat.
- [ ] Migrate `s3-code/workspace/v1` by validating the complete snapshot, preserving IDs, project membership, providers, and message order. Commit the migration marker and all rows in the same IndexedDB transaction. Guard initialization with an origin-scoped Web Lock so an opening tab cannot replace the work of another tab. Keep the legacy value as a recovery source and make retries idempotent. Surface malformed storage or quota failures with recovery actions and retain the original bytes.
- [ ] Verify first run, reload, a failed import followed by retry, persistence rejection and rollback, and cross-tab updates. Verify that a project deletion concurrent with a chat move cannot leave a chat pointing to a deleted project.

## 4. Add typed navigation, shared UI state, and forms

**Files**  
Update `src/routes/index.tsx`, `src/components/sidebar-actions.tsx`, and `src/components/file-action-dialog.tsx`. Keep the workspace-scoped UI store in `src/components/workspace.tsx` and reusable presentation controls under `src/components/ui`.

- [ ] Validate optional `project` and `chat` search fields with Zod on `/`. Use typed links and navigation, resolve IDs after DB startup, and fall back to the default project for missing IDs. Resolve a valid legacy selection as part of first-run migration when the URL omits selection, then replace the URL with the resolved selection.
- [ ] Add `@tanstack/react-store` for drawer coordination and per-run status and reply text shared by the workspace, composer, and transcript. Scope it to a workspace instance. Keep provider credentials server-side and keep request cancellation with the stream lifecycle.
- [ ] Add `@tanstack/react-form` to the existing dialogs. Share field validation with the mutation schemas. Preserve dialog focus, keyboard behavior, and the input when persistence fails.
- [ ] Verify Back and Forward, direct links to deleted or mismatched IDs, invalid names, keyboard submission, and consecutive replies without stale text or cancellation leaking between runs.

## 5. Give Router and Table a file-browsing flow

**Files**  
Add `src/routes/files.tsx` and `src/components/files-table.tsx`. Reuse `src/workspace.queries.ts`, `src/components/files-drawer.tsx`, and the existing editor.

- [ ] Add a Files route with validated directory, filter, and sort search params. Use `loaderDeps` for directory identity only. Keep file previews and privileged filesystem data browser-loaded. On client navigation, the Files loader awaits Query’s ensureQueryData for the directory. On the server, the loader skips the directory prefetch. On direct entry, SSR renders the shell and the file query loads after hydration. Render the directory through the same query options, with explicit pending, empty, retry, and error states.
- [ ] Exercise SSR Query hydration with a small shell capabilities query backed by Start and limited to public, static provider availability and feature flags. Have the shell loader call `ensureQueryData` and the shell consume the same options. Inspect the dehydrated output for the expected flags and absence of paths, file data, account status, or credentials.
- [ ] Add `@tanstack/react-table` for a directory details view with name and entry type columns. Keep the tree for hierarchy. Share a single directory listing between both surfaces and open files through the existing editor. Use path-based row identity for keyboard selection and route-backed sort/filter state for deep links.
- [ ] Verify direct entry and client navigation, a settled SSR query without an immediate duplicate fetch, a single listing request shared by tree and table for the same path, and a rename reflected in both views.

## 6. Finish the stream boundaries and showcase documentation

**Files**  
Update `src/routes/api.chat.ts`, `src/routes/api.terminal.ts`, `src/chat-client.ts`, `src/chat.server.ts`, `src/codex.server.ts`, `src/components/terminal-drawer.tsx`, `src/terminal.server.ts`, and `README.md`.

- [ ] Keep chat as a Start server route and normalize upstream provider events into shared, runtime-validated delta, completion, and failure frames. Parse across chunk boundaries, handle premature disconnect and malformed events, and propagate cancellation to the provider.
- [ ] Keep terminal transport as a Start server route, with validated start, write, and resize requests and validated start metadata. Carry terminal output as bytes. Preserve session limits and clean up the PTY when the drawer closes or the stream disconnects.
- [ ] Test fragmented frames, both chat providers through stubs, abort during a reply, terminal disconnect, and malformed inputs. Run the focused tests, `npm run typecheck`, and `npm run build`. Smoke-test a production preview through project creation, chat reload, file browsing and save, and opening and closing the terminal.
- [ ] Add a README feature map pointing to the actual routes and modules. Document local data ownership and show one representative flow from validated route state through loader, Query, server function, and UI. Record the commands used to verify each shipped phase.

## 7. Adopt Tabler icons and refresh the README

- [x] Install and use [`@tabler/icons-react`](https://www.npmjs.com/package/@tabler/icons-react) in the TanStack Start web app. Replace Lucide imports with individually imported Tabler glyphs and preserve accessible labels on icon-only controls.
- [x] Install and use [`@tabler/icons-react-native`](https://www.npmjs.com/package/@tabler/icons-react-native) in the Expo app under `apps/mobile`. Scope the native dependencies to that app and verify that Expo bundles its project screen for iOS and Android.
- [x] Update `README.md` to reflect the shipped application logic and feature set. Cover setup, providers, filesystem and terminal behavior, browser data storage and migration, the TanStack feature map, and test, typecheck, build, and preview commands. Verify the documented steps against the shipped app.

## 8. Package desktop releases for macOS and Linux

- [ ] Prototype a shared desktop launcher around the production TanStack Start app. Evaluate Electron Forge first because the app already depends on a Node runtime and native PTY bindings. Bundle the runtime, rebuild or package `node-pty` per OS and architecture, and keep the server bound to loopback.
- [ ] Give the packaged app a stable storage origin or provide an explicit migration so upgrades retain browser-owned projects and chats. Start the workspace in a user-selected directory and shut down the server, provider adapters, and PTYs on quit.
- [ ] Produce a macOS DMG for Apple Silicon first. Add an Intel build if it is a supported target. Use Developer ID signing, notarization, and ticket stapling. Verify Gatekeeper and first launch on a clean Mac. [Apple packaging guide](https://developer.apple.com/documentation/xcode/packaging-mac-software-for-distribution)
- [ ] Start Linux distribution with a `.deb` for Ubuntu and Debian and a portable archive. Decide on RPM, AppImage, or additional architectures based on the supported distributions. Test installation, launch, file actions, and terminal behavior on clean Linux systems. [Electron Forge makers](https://www.electronforge.io/config/makers)
- [ ] Add versioned CI artifacts, checksums, and a draft GitHub Release after clean-machine smoke tests. Cover chat, workspace persistence across an upgrade, file editing, and terminal start and shutdown before making installers public.

## 9. Ship Expo builds for iOS and Android

- [ ] Define the mobile release feature set before store submission. The current Expo app saves projects locally. If mobile gains access to desktop workspace features, design an authenticated connection and workspace authorization before exposing any desktop service.
- [ ] Add signed production EAS profiles alongside the existing preview and simulator profiles. Verify a device build on each platform, including safe areas, keyboard behavior, persistence after app restart, and upgrades.
- [ ] Use TestFlight for iOS and Google Play internal testing for Android before store rollout. Prepare store metadata, screenshots, and the privacy disclosures that match the shipped features. Release through the App Store and Google Play once the device and store checks pass. [Expo store submission guide](https://docs.expo.dev/deploy/submit-to-app-stores/)

## Reference documentation

- [TanStack Start server functions](https://tanstack.com/start/latest/docs/framework/react/guide/server-functions) and [server routes](https://tanstack.com/start/latest/docs/framework/react/guide/server-routes)
- [TanStack Router and Query integration](https://tanstack.com/router/latest/docs/integrations/query)
- [TanStack DB IndexedDB collections](https://tanstack.com/db/latest/docs/collections/indexed-db-collection)
- [TanStack Store React API](https://tanstack.com/store/latest/docs/framework/react/reference/functions/useCreateStore)
- [TanStack Table state](https://tanstack.com/table/latest/docs/framework/react/guide/table-state)
- [TanStack Form validation](https://tanstack.com/form/latest/docs/framework/react/guides/validation)
