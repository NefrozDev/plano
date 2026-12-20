# AGENTS.md

## Purpose

This repository is a learning and technical-interview showcase. When changing backend code, explain the relevant NestJS and TypeScript concepts in plain language, including why a change is needed and how it is verified.

These instructions are also intended to be reusable when starting another Angular and NestJS repository.

## Repository boundaries

- `Frontend/` contains the Angular application.
- `Backend/` contains the NestJS REST API.
- `Common/` is reserved for framework-independent contracts shared by both applications.
- Frontend and Backend may depend on Common. Common must not depend on either application.
- Keep one Git repository at the root. When scaffolding nested applications, always disable creation of nested `.git` directories.
- Install dependencies locally in the relevant package. Do not require global Angular or Nest CLI installations.
- Both apps run on Node 24 (`.nvmrc`, CI, Dockerfiles; keep them in sync). Angular 22 needs `^24.15` and TypeScript 6.0. The frontend still runs on Zone.js through `provideZoneChangeDetection()` in `app.config.ts`; going zoneless is a deliberate future change, not a side effect of an upgrade.

## Root commands

- Start Angular: `npm run start:front`
- Start NestJS in watch mode: `npm run start:back`
- Start or stop the local PostgreSQL (Docker): `npm run db:start`, `npm run db:stop`
- Build NestJS: `npm run backend:build`
- Lint NestJS: `npm run backend:lint`
- Run NestJS unit tests: `npm run backend:test`
- Run NestJS end-to-end tests: `npm run backend:test:e2e`
- Check the frontend's accessibility in Chromium: `npm run frontend:test:e2e`

Keep these root commands working when package scripts change.

## NestJS architecture

- Use strict TypeScript settings for new NestJS projects.
- Organize business capabilities as feature modules under `Backend/src/`.
- Controllers handle HTTP transport concerns.
- Injectable services/providers contain application logic.
- Modules declare and connect controllers, providers, imports, and exports.
- Keep the root `AppModule` focused on composing configuration and feature modules.
- Apply shared HTTP setup through `configureApp()` in `Backend/src/app.config.ts` so runtime and end-to-end tests use identical configuration.
- Keep the REST prefix at `/api/v1` unless a deliberate versioning change is requested.
- Keep the Angular development origin configurable through `FRONTEND_URL`; its local default is `http://localhost:4200`.
- Use a global `ValidationPipe` with `whitelist`, `forbidNonWhitelisted`, and `transform` enabled.
- Never commit `.env`. Maintain a safe `.env.example` containing names and non-secret defaults.

## Domain rules

- A user can belong to several groups (at most 20); every group route except create and join takes `:groupId`, and a group the caller is not in answers 404.
- "Contacts" are a user's friends plus the members of all their groups (`ContactsService`, `GET /contacts`). Anything that shares or invites (list members, event participants) must go through contacts, so unfriending or leaving a group revokes access.
- Friendships are mutual: one `friendships` row per pair (unique index on the unordered pair), accepted by the recipient. User search is a capped username prefix match that never returns e-mails.
- Blocking (`user_blocks`, `BlocksService`, `PUT`/`DELETE /blocks/:userId`, the Social tab's friends panel and group pages) ends the friendship or request between the two and clears their friend notifications; unblocking brings no friendship back. While either has blocked the other, `hiddenUserIds()` keeps them apart: neither finds the other in search, a friend request answers `friends.userNotFound` (the blocked person is never told), and in shared groups both stay members but are hidden from each other, so they are not contacts and what they shared is revoked as after an unfriend. What a third person shares with both is unaffected. Anything new that lists people to a user must skip `hiddenUserIds()`.
- Profile pictures live in `users.avatar` (bytea, `select: false`). The type is read from the file's first bytes, never from the client. URLs carry `?v=avatarVersion` so they can be cached forever.
- Accounts belong to the Synapse identity service (synapse-auth, OpenID Connect). Plano is its client `plano`: `GET /auth/login` sends the browser there (state, nonce and PKCE in the `plano_sign_in` cookie, 10 minutes), `GET /auth/callback` opens Plano's own 30-day session (`sessions.oidcSid` keeps the identity session). Arriving on `/login` without a `signIn` result, the page first tries a silent sign-in (`?silent=1`, `prompt=none`): signed in at once when the account is open in another Synapse app, otherwise back on `/login?signIn=none`, and the sign-in cookie then holds `silent-tried` so arriving again within its 10 minutes skips the attempt. Only a page with a `signIn` result waits for the button, which keeps it from looping. A Plano user has the identity `sub` as id; its name, username and e-mail are copies refreshed at each sign-in (`AuthService.signIn`), so they are not unique here. Changing them, the password, recovery and deletion happen on the account page (`SYNAPSE_ACCOUNT_URL`); Plano keeps the language and the picture.
- Showing a list or an objective on the home page has one control everywhere: `app-home-pin-button` (`shared/ui`), the house in the header of its page, for every role, filled while pinned, confirmed by a toast (`pinnedMessage()`). Never put it in a menu or a form: anything new that can be pinned uses it the same way.
- Each member arranges lists for themselves: `list_preferences` (one row per user and list: `position`, `onHome`) orders their overview and pins lists to their home page (`GET /lists/home`). Never store such choices on the list itself: shared lists would change for everyone.
- Each list entry has a chat (`list_entry_comments`, `ListEntryChatService`) under its short notes: anyone who can open the list writes in it, viewers included; people remove their own messages, the owner any. `list_entry_followers` says who is told: adding the entry, being assigned it or writing in it follows it, and an unfollow (`following: false`) survives being assigned again. A `list.comment` notification targets the list with the entry as item (opening the list reads it, losing the list clears it) and the bell opens that entry (`/lists/:id?entry=`). `list_entries.commentCount` moves with each message, which publishes `list.changed`, so an open chat reloads. `list_entry_chat_reads` keeps when each person last opened a chat (moved by `GET …/comments`, which returns the previous `readAt`; kept apart from followers so reading never counts as a follow choice): the app tints the messages of others written since, with a news dot, until another entry is opened. The chat shows newest first under its field; Enter sends, Shift+Enter or Ctrl/Cmd+Enter writes a new line.
- Notifications are stored per user (`notifications`, `NotificationsService.notify()` after the commit, outside the write lock). The same kind on the same target joins an unread one (`count`). Losing access to a list or objective (`ListChangesService.removed()`, `ObjectiveChangesService` "lost"), or a friendship ending, deletes what was about it. The home page bell lists them; closing it without opening one reads all it showed (`POST /notifications/read-all`, up to the newest shown, so later news stays unread); the agenda, lists and objectives tabs count their area, and the Social tab counts friend news; a screen calls `readNotificationsWhileOpen()` to read what is about its place. Anything new worth telling goes through `notify()`, never a client-side counter. The exact thing it is about gets a yellow dot (`app-news-dot`): a notification names what changed inside its target (`itemIds`, from `notify({ itemId })`: added entries, comments), `readNotificationsWhileOpen()` returns those ids (and the person for friend news, the guest for an answer) so the screen keeps them marked until it closes although they were read on opening, and lists of places mark those in `NotificationsStore.unreadTargets`. A new kind of news says what it points at, or the user cannot find it.
- Friend changes are pushed live once committed (`friend.requested`, `friend.accepted` with the other person's public profile, `friends.changed`). The app's `FriendNotificationsService` turns them into a toast; the counts are the notifications'.
- Objectives are trees (`objectives`, with `rootId` and `parentId`): one owner per tree, at most 10 levels and 500 objectives, because a whole tree is loaded per request. `ObjectiveTree` is the one place that computes progress and roles, without touching the database. Every write goes through `ObjectiveWriterService.change()`: permission, transaction, statuses settled from progress, then live events once committed. A parent's bar is the weighted average of its children; only a complete objective shows 100. An objective without a bar (`none`) that has unarchived sub-objectives is done exactly when they all are: `settleStatuses()` settles it (deepest first), so ticking, deleting, archiving or adding a sub-objective completes or reopens it, and `PUT /completed` refuses it (`objectives.completedByChildren`); only a leaf is ticked by hand. A sub-objective starts in its parent's category; changing an objective's category takes along the sub-objectives still in the old one, all the way down (`followCategory()`), but not one put in another category, nor what is below it.
- An objective invitation (`objective_members`) reaches that objective and everything below it, nothing above, and the strongest role on the way up decides. `viewer` reads, `contributor` moves things forward, only the owner changes structure, settings and people. Going through contacts revokes access as for lists. Privacy is enforced in `ObjectiveViewService` and `ObjectiveChangesService`: above what was shared, people get names only (`breadcrumb[].id` and `parentId` are null), no progress, no other people, and events never carry an id they may not know. Any new field or event on objectives needs a test in the "leaks nothing" style (`objective-members.service.spec.ts`).
- Lists link to objectives (`lists.objectiveId`, one objective per list, `ObjectiveListsService`). Only the objective's owner links, and only lists they own; linking shares nothing, so `ObjectiveDetail.lists` holds only the lists the viewer can open (`ListAccessService.visibleTo()`). The `list` progress mode counts checked items of linked lists, except lists that delete checked items. A list change reaches objectives through `ListChangesService.objectiveListsChanged`, so lists never depend on objectives.
- Completing the open objective (own action or live update) raises `ObjectivesStore.celebration`; `ObjectiveCelebrationComponent` lets the owner restart (`POST /objectives/:id/restart`, top-level only: the period goes to its history, "Liste" mode lists are unchecked), archive or delete it. Every deletion goes through `ObjectiveRemovalService`, which asks whether the linked lists go too (`?deleteLists=true`; kept by default, counted by `linkedListCount` for the owner only).
- Recurring objectives restart lazily: there is no background job, `ObjectiveRecurrenceService.restartDue()` runs on the way to the screens, so any new way of reading objectives must call it. Only what is dated from `periodStart` counts, and days are the server's (UTC). Periods follow the calendar (`periodStartOf()`: week from Monday, month from the 1st, year from 1 January): a monthly habit counts every day of the month, those ticked before it was created or its pace turned on included. Creating, turning on or changing a pace starts the calendar period of today (or of a start still to come), never the day of the edit; a restart by hand starts today, and that period still ends with the calendar's. The app gets it as `ObjectiveDetail.periodStart` (the tree's, sub-objectives included): a figure shown beside a bar counts the same period, never everything logged. Objective reminders are stored per person, but nothing sends them yet.
- A count or a habit is the app's tracker ("run twice a week"). On a top-level one, the form offers its pace (*Rythme*) under the target instead of the *Répéter* switch: both set `recurrence`, so never show the two together. A habit's days are capped by its period (7 a week). Its tab judges each period, as a daily rate would call 2 days out of 7 a failure.
- The browser used to hold objectives (`PlanoData.objectives.items`): `ObjectivesStore` imports them once, in batches under the 100 KB body limit. Their ids are derived from the local ones, so sending them twice creates them once.
- Terms of use and privacy policy: Plano has none of its own. Those of the Synapse account (synapse-auth's `/terms`), accepted at sign-up, cover every Synapse Engineering app; the settings link there in a new tab (`SYNAPSE_TERMS_URL`) and Plano's old `/terms` address sends the browser there. They state facts about Plano (30-day session cookie, 10-minute sign-in cookie, local storage of the language and of a copy of the data, what sharing shows to others, what deleting the account erases, OVHcloud hosting, 14-day backups, no third-party trackers): when Plano changes one of them, update synapse-auth's terms in the same breath.
- Agenda events live on the server (`agenda_events`, `AgendaEventsService`); the browser imports its old events once (`POST /agenda/events/import`, without guests). The organiser invites contacts: each `agenda_guests` row holds the guest's answer (`pending`, `accepted`, `declined`) and their own `calendarId` and reminder. Only the organiser edits or deletes; a guest answers through `POST /agenda/events/:id/response`. Guests get `agenda.invited`, and the organiser gets `agenda.accepted` or `agenda.declined`, only when the answer changes. A declined event leaves the guest's agenda but still opens from a link. Pending invitations are listed above the calendar, and agenda notifications are read on the event, not on the calendar. The agenda routes resolve `AgendaStore.enter()`, so screens can read events synchronously.
- Nothing the app keeps lives only in the browser: the agenda settings, filters and calendar colours (`/settings/agenda`) and the objectives settings (`/settings/objectives`) follow the account, recently opened items included. What an older browser held moves once to an untouched account, then is reset (`BrowserSettings`); a later device keeps the account's. Only the language before sign-in stays local. Never add new `localStorage` state.
- The identity service calls `POST /auth/backchannel-logout` (a signed logout token: end the sessions of that `sid`, or of that `sub`) and `POST /auth/account-deleted` (a signed `secevent+jwt` notice: delete the user, which cascades). Both are checked against its keys (`identity-tokens.ts`), never trusted unsigned. `POST /auth/logout` answers `{ redirectTo }`: the identity service's end-session address, which signs out of every Synapse app. In e2e tests, `FakeIdentity` replaces `OidcClientService` and `registerUser()` signs in through `AuthService` directly.

## Frontend i18n

- Transloco translates at runtime. `Frontend/src/i18n/fr.json` is the source language; `en`, `nl`, `es`, `de` and `it` must get every new key in the same change (each file is a lazy chunk with a hashed name).
- No text is written in a template or in TypeScript: every word the user sees, `aria-label`, `placeholder` and `title` included, is a key of the six files. Templates use the `transloco` pipe; TypeScript uses `t()` and `tCount()` (`core/i18n/translate.ts`), which read the interface language as a signal, so a `computed` or a template using them follows a language change. Language names stay in their own language.
- Counted texts are `.one`/`.other` pairs picked by `tCount()` or the `count` pipe with the language's plural rules (French says "0 élément", English "0 items"); never write "objectif(s)".
- Dates and numbers go through `core/time/dates.ts`, `formatNumber()` and `formatLocale()` (fr-FR, en-GB, nl-BE, es-ES, de-DE, it-IT), never a fixed locale. Weekday names come from `Intl`, not from lists.
- Lists of labels in code (categories, statuses, roles, icons, filters) hold translation keys. Data the API names for the user (built-in calendars, days and items of a goal, deleted accounts) is translated by the app: the API sends ids or empty values, never French.
- API errors carry an `errorCode` from `API_ERROR_CODES` (Common) next to an English `message` for developers: `throw new ConflictException('…', errorCode('groups.alreadyMember'))` (`Backend/src/errors/error-code.ts`). The app shows `apiErrors.<code>` through `httpErrorMessage(…, { useServerCode: true })` and never shows the message. A new code needs its text in the six files (a spec checks it).
- `src/i18n` specs keep the six files in step: same keys, none empty, same `{{placeholders}}`. A `.one` has its `.other`.
- The language follows the account (`users.locale`); before sign-in it is this browser's last choice, then the browser languages, then French.
- Every TestBed loads the French texts through the unit-test `providersFile` (`src/test-providers.ts`), so specs assert French strings.
- `src/test-setup.ts` starts the Transloco service before each spec file, so specs of plain functions get the French texts from `t()` too.

## Frontend state

- Client state lives in signal stores over the API, the server being the source of truth. New stores, and existing ones when they are reworked, use NgRx SignalStore (`@ngrx/signals`), one at a time; classic NgRx Store is not used.
- Settings of an area go through `withAccountSettings()` (`core/settings`): read synchronously (defaults until loaded, never another account's), changed at once, sent in order (`concatMap`), reloaded when refused. Specs get them from an in-memory fake (`providePlanoTesting`); settings specs pass `{ settingsApi: false }` to see the requests.

## Frontend layout

- `AppShellComponent` (`shared/ui/app-shell.component.ts`) holds every signed-in screen. On a phone the screen fills the window and draws its own `app-bottom-nav`; from 900px wide (the desktop breakpoint, `--desktop` in `styles.scss`: media queries cannot read variables, so each rule repeats `(min-width: 900px)`) the shell shows `app-side-nav` on the left, the tab bar hides, and the screen sits in a centred column. A screen sets its column with `--screen-width` on its `:host`: 46rem by default for forms and settings, 64rem for the list and objective pages, 90rem for the home page and the lists, objectives and agenda overviews, which lay their cards out in columns there. From 1200px wide (`mediaQuery()`, `core/browser/media-query.ts`) an open list entry sits beside its list (`entry-aside`, 26rem) instead of covering it, and the list stays usable. A wheel over the margins or the side bar scrolls the screen's container under the column's centre (`forwardWheel()`, `shared/ui/forward-wheel.ts`): screens scroll inside their own container, not the page. Both bars take their items from `main-nav.ts`, and the side bar marks the section from the URL (`sectionOf()`). A floating button sits in the column's corner on a computer, not above a tab bar. Every signed-in screen must be routed as a child of a shell route (`app.routes.ts`, `agenda.routes.ts`, `objectives.routes.ts`) the group pages included (`/groups`, `/groups/:groupId`, under the Social tab); a top-level route loses the side bar. `app-auth-shell` is only for the signed-out sign-in page. `app.routes.spec.ts` pins the shell's children and `e2e/desktop.spec.ts` checks the side bar on every shell screen.

- Every face goes through `app-user-avatar` (or `app-avatar-stack`, which uses it): the picture when there is one, initials otherwise or if it fails to load. Never draw initials by hand, and have the API send `avatarVersion` with any person it names, or their picture will not show.

- A screen reached from several places (the settings) sets `[returnToPrevious]="true"` on `app-page-header`: its arrow goes back in history, and to `backLink` only when the app was opened on it.

- Everything about people lives in the Social tab (`/social`, fifth tab of `app-bottom-nav`): friends (`FriendsPanelComponent`) and, under `?tab=groups`, the user's groups (`SocialGroupsComponent`). Friend notifications lead there, and the group pages (`/groups`, `/groups/:groupId`) go back to `/social?tab=groups`. The settings keep the profile, language, legal texts and sign-out: never put friends, groups or invitations there.

- Every launch opens on `SplashScreenComponent` (in `AppComponent`): 2 seconds or any tap, click or key, while the requested screen loads underneath. It covers the whole window, on a phone and on a computer.

- iOS Safari zooms in on any focused field under 16px and stays zoomed. `provideInputFocusZoomFix()` (`core/browser/input-focus-zoom.ts`) adds `maximum-scale=1` to the viewport on iOS only: iOS still allows pinch-zoom with it, Android would not and does not zoom on focus. Keep it when touching `index.html`'s viewport, or fields under 16px zoom again.

- List icons: `ListIcon` (Common) names them, `LIST_ICON_SHAPES` draws them and `LIST_ICON_GROUPS` orders the picker (`features/lists/ui`); the API accepts the keys of its own `Record<ListIcon, true>`. A new icon needs all three, at most 16 characters. Always draw one with `app-list-icon` (sized by `--list-icon-size`), never a copied svg.

- Enter saves a text field everywhere. Put the fields of a screen or panel in a `<form>` whose save button is `type="submit"` (other buttons `type="button"`); a field saved on `change` outside a form takes `appCommitOnEnter` (`shared/ui`), which leaves it so `change` fires once. In a `textarea`, Enter writes a new line, except where a one-line name is typed (list entries).

- What can be deleted from a list swipes left (`SwipeToDelete`, `shared/ui`): touch, mouse, touchpad and the Delete key; the owner gets a confirmation, anyone else a toast saying why. On a card that is a link (`ObjectiveSwipeCardComponent`), stop the click ending a swipe in the capture phase, as `RouterLink` listens on the link itself, and prevent `dragstart`, or the link's native drag cancels a mouse swipe.

## Fresh NestJS scaffold checklist

When creating a new backend in an existing repository:

1. Use the Nest CLI through `npx`; do not install it globally.
2. Use strict mode, npm, and skip Git initialization.
3. Verify the target directory before scaffolding and preserve existing files.
4. Confirm generated dependencies before installing more packages. A CommonJS Nest scaffold still generates Jest; this repository uses Vitest (see Testing expectations), so replace it rather than adding a second runner. `@nestjs/testing` and Supertest are runner-agnostic.
5. Add configuration and validation packages only when the application uses them.
6. Add a health endpoint and cover it with both unit and end-to-end tests.
7. Run build, lint, unit tests, and end-to-end tests before reporting completion.

## TypeScript and test-runner lessons

### Test globals missing in editor

If VS Code reports that `describe`, `it`, `beforeEach`, `expect` or `vi` cannot be found, first verify that `vitest` is installed and that the relevant tsconfig lists `vitest/globals` in `types`. Do not reinstall packages blindly.

End-to-end tests under `Backend/test/` need a TypeScript project that explicitly loads the Vitest globals. Preserve `Backend/test/tsconfig.json` with these essential settings:

```json
{
  "extends": "../tsconfig.json",
  "compilerOptions": {
    "noEmit": true,
    "rootDir": "../..",
    "types": ["node", "vitest/globals"]
  },
  "include": ["./**/*.ts", "../src/**/*.ts"]
}
```

The `rootDir` must be `../..` (the repository root) because end-to-end tests import files from `Backend/test` and `Backend/src`, and those import types from `Common/src`. Without it, editors may report TS6059 for files outside the declared root.

### Sharing types from Common with the backend

- The backend may only `import type` from `@plano/common`; ESLint enforces it. Common is compiled with the Angular app, not shipped with the API, and type imports disappear at build time.
- `Backend/tsconfig.json` sets `rootDir` to `..` so `Common/src` is part of the program. The build output is therefore `Backend/dist/Backend/src/main.js`: `nest-cli.json` (`entryFile`) and `start:prod` point there.
- Never resolve runtime paths with a fixed number of `..` from `__dirname`: the depth differs between `src` and `dist`. Resolve from the Backend package root instead (walk up to the nearest `package.json`).

After creating or moving a `tsconfig`, VS Code may retain its previous in-memory project graph. Only suggest **TypeScript: Restart TS Server** if correct configuration is present but stale diagnostics remain. A restart is a cache refresh, not a dependency fix.

### TypeScript compatibility

- Do not add `baseUrl` merely to support path aliases. It is deprecated in TypeScript 6 and planned for removal in TypeScript 7.
- If aliases are needed, use explicit `paths` entries with paths relative to the `tsconfig` file and verify them with the installed TypeScript version.
- Do not hide migration warnings with `ignoreDeprecations` when the deprecated option can safely be removed.
- With `isolatedModules` and decorator metadata enabled, import types used in decorated signatures with `import type`.

## Deployment

- Target: OVH VPS `57.129.169.235`, app served at `plano.synapseengineering.dev` (domain on Cloudflare, record proxied; `mail` stays DNS only because Cloudflare does not carry SMTP/IMAP). The apex and `www` belong to the owner's portfolio on Vercel, which acts as the shell for their projects: never touch those DNS records.
- The same VPS (Ubuntu 26.04, 3.7 GB RAM) runs Mailcow for `mail.synapseengineering.dev`. Mailcow's nginx owns ports 80/443 and terminates HTTPS for Plano too (`deploy/mailcow-plano.conf`). Proxied apps (Plano, Erudi, auth, Semver Sage) do not use Mailcow's certificate: the zone is in Full (strict), their vhosts serve the Cloudflare Origin CA wildcard and accept only this zone's client certificate (zone-level Authenticated Origin Pulls, signed by a private CA kept on the VPS), and take the client address from `CF-Connecting-IP`. The shared files live in Mailcow's `data/conf/nginx/cloudflare/` (versioned here as `deploy/mailcow-cloudflare-*.inc`; the key never leaves the VPS); `ADDITIONAL_SAN` stays empty, as a proxied name cannot pass Mailcow's ACME check. Plano publishes no port and joins the Mailcow Docker network as `plano-web`. Never change the firewall, Mailcow ports or its certificate flow: a mistake breaks e-mail. Mailcow's `data/conf/nginx/` is mounted as `/etc/nginx/conf.d` (loaded via `*.conf`); always run `nginx -t` in `nginx-mailcow` before reloading.
- Memory is tight: keep `mem_limit` on every Plano service and never build images on the VPS.
- Flow: GitHub Actions (`.github/workflows/ci.yml`) lints and tests both apps, then, only on `main` and only if every check passes, pushes `ghcr.io/nefrozdev/plano-api` and `plano-web`; keep CI commands in sync with the package scripts; on the VPS, `git pull`, then `docker compose -f compose.prod.yaml pull && ... up -d`.
- Stack: Caddy (`Frontend/Dockerfile` + `deploy/Caddyfile`, plain HTTP) serves Angular and proxies `/api` to the `api` service; Postgres has no published port.
- Frontend and API share one origin, so `FRONTEND_URL` is `https://$DOMAIN` and CORS/origin checks need no changes. Keep it that way unless a separate API domain is deliberately introduced.
- Docker build context is the repository root for both images because they compile `Common/`. Keep `.dockerignore` excluding `node_modules`, `dist` and `.env`.
- The production `.env` exists only on the VPS (template: `.env.production.example`). Use hex passwords: the DB password is embedded in `DATABASE_URL`.
- Rate limiting (`@nestjs/throttler`, global guard, a stricter `@Throttle` on `/auth/login`) keys on `req.ip`. That only works because `configureApp()` trusts private proxy hops and `deploy/Caddyfile` sets `trusted_proxies`; keep both, or every user shares one bucket. The store is in memory, which is fine only while the API runs as a single instance.

## Testing expectations

- The frontend meets WCAG 2.2 AA. `Frontend/e2e` (Playwright, in CI) opens every screen and state of `support/screens.ts` against the production build with a mocked API (`support/mock-api.ts`, built from the unit-test fixtures and `createMockPlanoData()`), past the splash, on 15 October 2026. It checks the automated axe rules (desktop and phone), the keyboard (each focus stop has an indicator at 3:1 and is not hidden, by the bottom bar included), and reflow and text spacing at 320px. `languages.spec.ts` opens the screens in the five other languages (the account's `locale` in the mock): `lang` set, no untranslated key, reflow at 320px, and text spacing in German. A new screen or state goes into `screens.ts`; an axe exception names its reason there. Text colours go through `--color-text-muted` and the darkened palettes (`people.ts`, the `color-mix` of list and calendar colours), never a lighter grey. Screen readers, reading order and the wording of texts still need a manual check.

- Unit tests should exercise controllers/services without opening a network port.
- End-to-end tests should create the real `AppModule`, call `configureApp(app)`, and exercise versioned HTTP routes through Supertest. `createTestApp(overrides)` replaces providers that reach outside, e.g. `MailService` to capture e-mails.
- Do not run `npm run backend:build` while `npm run start:back` is running: both write `Backend/dist` and the watcher crashes on half-written files.
- Do not duplicate global prefix, validation, or CORS configuration inside tests.
- Every test needs at least one real `expect(...)`: SonarQube does not count Supertest's `.expect(404)` or `HttpTestingController`'s `expectOne()`, `expectNone()` and `verify()`, and flags the test as a blocker. Assert something that matters, such as the error body or that nothing changed, not a formality.
- Type-check the end-to-end project when changing its configuration:

```powershell
.\Backend\node_modules\.bin\tsc.cmd --project Backend\test\tsconfig.json
```

- On non-Windows systems, use the equivalent local TypeScript executable.
- Backend tests run with Vitest (`vitest.config.mts`, `vitest.config.e2e.mts`). Vitest compiles TypeScript with esbuild, which drops the decorator metadata Nest's dependency injection needs, so both configs compile through SWC (`unplugin-swc`). The e2e config spreads the unit one: `mergeConfig` would concatenate the `include` arrays and run both suites.
- Under Vitest the code runs as ES modules: `vi.spyOn` cannot replace a named import such as `scrypt` from `node:crypto`. Use `vi.mock()` with `importOriginal` instead (see `password.service.spec.ts`).
- Frontend unit tests run with Vitest in browser mode (headless Chromium through Playwright, `@angular/build:unit-test`), not jsdom: specs rely on `<dialog>.showModal()`, `navigator.clipboard` and real layout. Run `npm run test:browser-install` (in `Frontend/`) once per machine. Zone's `fakeAsync`/`tick` do not work under Vitest; use `vi.useFakeTimers()` and `vi.advanceTimersByTime()`.
- Global styles scoped under a component tag (e.g. `app-list-detail .entry-name-editor`) do not match in specs: the TestBed root is not that tag. Wrap the rendered element in a temporary element of that tag to test them.
- Do not call `setPointerCapture()` on `pointerdown` of something that is also tapped: the browser then retargets the click to the capturing element, so a tap on a button inside it is lost. Capture once the press becomes a drag or swipe (`SwipeToDelete`). Specs calling `.click()` on the button do not catch this; dispatch the pointer events too.
- For code that depends on today, in specs running real queries: `vi.useFakeTimers({ toFake: ['Date'] })` freezes the date and leaves the timers the database driver needs.
- A request from a lazy-loaded screen comes a few macrotasks after navigating: wait with `vi.waitFor()` and `http.match()`, as a fixed number of ticks is flaky on a cold start.
- `toObservable()` emits from an effect, which runs on change detection: call `fixture.detectChanges()` after changing the signal before waiting on a debounce.
- ES module exports cannot be spied on in frontend specs either: inject the dependency (e.g. `AVATAR_RESIZER`) so specs can provide a fake.
- TypeScript 6 no longer loads every installed `@types/*` package: `types` defaults to `[]`. `Backend/tsconfig.json` lists `node` and `vitest/globals`; `tsconfig.build.json` narrows it to `node` so production code cannot use test globals.

## Completion checklist

For backend changes, run the relevant subset and report exact results:

```bash
npm run backend:build
npm run backend:lint
npm run backend:test
npm run backend:test:e2e
```

Also run `git diff --check`. Do not claim the changes are committed or pushed unless Git confirms it.

## Commits

- Agents may commit on their own once a logical change is complete and verified; pushing stays with the owner.
- Keep commits granular: one logical change each (for example infrastructure, backend feature, frontend follow-up), never a large mixed commit.
- Message format: `<Prefix>: <imperative summary>` with `Feat`, `Fix`, `Impr`, `Chore`, `Test` or `Docs`, plus a short body explaining why when it is not obvious.
