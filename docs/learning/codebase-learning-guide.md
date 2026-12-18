# Reigel Complete Coding Course

## Course purpose

This is a learning course, not a short architecture summary. It teaches the programming ideas and technologies used by Reigel from the ground up, then repeatedly connects each lesson to real files in this repository. The course order matters: learn basic JavaScript before TypeScript, TypeScript before React, and the request/data basics before Redis, BullMQ, and crawler internals.

The goal is not to memorize every file. The goal is to be able to open a Reigel file, explain what each important line is doing, follow the data to the next layer, and make a small safe change with a test.

## How to use the course

Study one chapter at a time. Type the examples into a scratch file, predict the output, run them, then compare with the real file named in the chapter. Do not copy the short teaching examples directly into production: they omit important production concerns such as validation, authorization, error reporting, and concurrency controls.

For each topic use this loop:

1. Learn the idea in the chapter.
2. Read the named Reigel file in your editor.
3. Explain the real code aloud in plain language.
4. Do the exercises in a scratch file or a focused unit test.
5. Make a tiny change only after you understand how data enters and leaves that code.

The codebase is large. Use search to navigate it:

```bash
rg -n "handleReCrawl|startCrawl" growthx-ai-seo/src
rg -n "startCrawlJob|processCrawlJob|processPageFetch" growthx-ai-crawler/src/modules/crawler
rg -n "bulkAddPageFetchTasks|settlePageFetchTask" growthx-ai-crawler/src/modules/queue
```

`rg -n` finds a symbol and its line. `sed -n '100,160p' file.ts` displays a small range. Read the imports at the top of a file to discover dependencies, and search for a called function to continue tracing.

## Part 1: Programming foundations

### Chapter 1: What a program does

A program receives input, runs instructions, and produces output. In Reigel, a user clicking “Run audit” is input. The dashboard sends an HTTP request. The backend creates a job. A worker crawls pages. The database stores observations. The dashboard displays a result.

```ts
const pageCount = 3;
const issueCount = 2;
const summary = `Crawled ${pageCount} pages and found ${issueCount} issues`;
console.log(summary);
```

`const` creates a named binding. The `=` assigns its initial value. A backtick string is a template literal; `${pageCount}` inserts a value into the string. `console.log` writes output to the terminal.

Programming is mostly data transformation. A crawler transforms a URL string into a normalized URL, then a response, then extracted fields, then findings. Keep asking: what is the input type, what rule runs, what output type is returned?

### Chapter 2: Values, variables, and operators

JavaScript has strings, numbers, booleans, arrays, objects, `undefined`, and `null`. Arithmetic operators include `+`, `-`, `*`, `/`, and `%`. Comparison operators include `===`, `!==`, `<`, `<=`, `>`, and `>=`. Use strict equality (`===`) so JavaScript does not silently convert unlike types.

```ts
let pagesCrawled = 0;
pagesCrawled = pagesCrawled + 1;
pagesCrawled += 1; // same operation, shorter spelling

const site = { domain: "example.com", verified: true };
console.log(site.domain); // example.com
```

Use `const` unless reassignment is needed; use `let` for a changing binding. `site.domain` reads an object property. `const` prevents reassigning `site`, but does not automatically freeze every property inside the object.

In the crawler, the same shapes appear in `CrawlJobPayload`, `PageFetchPayload`, `FetchOutcome`, and `CrawledPage`.

### Chapter 3: Conditions: if, else if, else

Conditions select which code runs. `&&` means both sides must be true. `||` means at least one side must be true. `!` reverses a boolean.

```ts
function statusLabel(status: number): string {
  if (status >= 200 && status < 300) {
    return "successful response";
  } else if (status >= 300 && status < 400) {
    return "redirect";
  } else if (status >= 400) {
    return "HTTP error response";
  } else {
    return "no normal HTTP response";
  }
}
```

The function checks branches in order. For 302, the first condition is false and the second is true, so it returns `redirect`. For 404, it returns `HTTP error response`. `return` stops the function immediately.

Reigel uses branching in `src/modules/crawler/crawl-summary.ts` to distinguish successful, redirected, blocked, errored, and unreachable pages. The real logic is more careful than this teaching example because an HTTP response and a network failure are different facts.

**Practice:** Write `isSuccessful(status)` for 200-299. Write `isRedirect(status)` for 300-399 but make 304 return false. Test 200, 304, 302, and 404.

### Chapter 4: Loops and iteration

A loop repeats instructions. `for...of` visits each item in a list. A counted `for` loop tracks an index. `while` repeats while a condition remains true.

```ts
const paths = ["/", "/about", "/contact"];
const urls: string[] = [];

for (const path of paths) {
  urls.push(`https://example.com${path}`);
}
```

On each iteration, `path` becomes the next array value. `push()` adds a value to an array. A loop must make progress toward stopping. A `while` loop that never changes its condition can run forever.

Crawler loops process frontier entries and HTML elements. In `crawl-engine.ts`, the queue is sorted by depth and a batch is removed with `splice()`. The loop stops when the frontier is empty or a crawl limit is reached.

```ts
let pageNumber = 1;
while (pageNumber <= 3) {
  console.log(pageNumber);
  pageNumber += 1; // progress: eventually the condition is false
}
```

**Practice:** Print depths 0 through 4. Then write a loop that visits an array of page records and collects URLs whose status is under 400.

### Chapter 5: Arrays, objects, and common methods

An array is an ordered list. An object groups named properties. Arrays are used for pages, headings, links, issues, and queue batches. Objects represent one page, crawl, or request.

```ts
const pages = [
  { url: "/", statusCode: 200 },
  { url: "/old", statusCode: 404 },
];

const successful = pages.filter((page) => page.statusCode < 400);
const urls = pages.map((page) => page.url);
const hasHomepage = pages.some((page) => page.url === "/");
```

`filter()` keeps matching items. `map()` transforms each item. `some()` answers whether any item matches. These methods return new values; they do not change the original list.

Reigel uses these methods in UI rendering, report preparation, and crawl summaries. Learn to identify the callback: `page => page.url` means “take a page and return its URL.”

**Practice:** Given an array of findings with `severity`, count critical items using `filter().length`. Make a second array of only their affected URLs using `map()`.

### Chapter 6: Functions, parameters, return values, and scope

A function packages reusable behavior. Parameters are its inputs; `return` sends its output back to the caller. Variables declared inside a function are local to it.

```ts
function addDepth(depth: number, amount = 1): number {
  return depth + amount;
}

const next = addDepth(2);    // 3, uses default amount
const deeper = addDepth(2, 3); // 5
```

`amount = 1` is a default parameter. `: number` is a TypeScript return type. The caller can reuse the function without repeating its calculation.

`normalizeUrl()` is a real Reigel utility function. It accepts a URL and options, validates and normalizes the URL, and returns a normalized string or an empty string. It is easier to test because it does not itself fetch a page or write to the database.

### Chapter 7: Errors and debugging basics

An error means an operation could not complete as expected. `try/catch` lets code react to a thrown error. `finally` runs cleanup whether the operation succeeds or fails.

```ts
try {
  const html = await readHtml(url);
  console.log(html.length);
} catch (error) {
  console.error("Could not read page", error);
} finally {
  releasePermit();
}
```

Do not confuse an HTTP 404 response with a thrown DNS/network error. The server answered 404; the latter means no response was received. Reigel models these separately in `FetchOutcome` and `FetchError`.

Debug by inspecting the actual value at a boundary: log or breakpoint the request payload, fetch result, extracted object, rule input, database result, API response, and rendered UI state. Do not log secrets or tokens.

## Part 2: JavaScript and TypeScript

### Chapter 8: JavaScript versus TypeScript

JavaScript runs in Node.js and browsers. TypeScript adds types that help the editor and compiler catch mistakes. TypeScript is compiled/transformed to JavaScript; the types are not present when the program runs.

```ts
function wordCount(text: string): number {
  return text.trim().split(/\\s+/).filter(Boolean).length;
}
```

The annotations say the input is a string and the result is a number. They do not check JSON received from the internet at runtime. Reigel uses runtime validation for incoming API data and TypeScript types for code-to-code contracts.

The crawler package uses TypeScript in NestJS. The frontend uses TypeScript in `.ts` utilities and `.tsx` React components.

### Chapter 9: Types, interfaces, unions, and optional values

Use a type to describe allowed values or object shapes. An interface is commonly used for object contracts. A union allows one of several values. `?` marks an optional property.

```ts
type CrawlStatus = "PENDING" | "RUNNING" | "COMPLETED" | "FAILED";

interface PageResult {
  url: string;
  statusCode?: number;
  indexability: "INDEXABLE" | "NOT_INDEXABLE" | "UNKNOWN";
}

const page: PageResult = { url: "/", indexability: "UNKNOWN" };
```

The compiler rejects `statusCode: "ok"` because it expects a number. The status can be omitted. `UNKNOWN` is an explicit state, not a synonym for `NOT_INDEXABLE`.

Real examples: `FetchOutcome` in `fetch/fetch.service.ts`, `PageFetchPayload` in `queue/queue.service.ts`, and `IndexabilityResult` in `crawler/indexability.ts`.

For values with distinct shapes, use a discriminated union. The shared literal field (here, `kind`) lets TypeScript narrow each case safely:

```ts
type FetchOutcome =
  | { kind: "response"; statusCode: number; html: string }
  | { kind: "network-error"; message: string };

function explain(result: FetchOutcome): string {
  if (result.kind === "response") return `HTTP ${result.statusCode}`;
  return result.message;
}
```

This pattern prevents treating a network failure as though it had an HTTP status. It matches the distinction Reigel makes between response evidence and transport failure.

### Chapter 10: Narrowing, generics, and utility types

Type narrowing uses conditions to prove a value is a particular type. A generic lets a function or class work with multiple types while retaining type checking.

```ts
function describeStatus(status?: number): string {
  if (status === undefined) return "no response";
  return `HTTP ${status}`;
}

function first<T>(items: T[]): T | undefined {
  return items[0];
}
```

Inside the second line after the `if`, TypeScript knows `status` is a number. `T` is a placeholder type inferred from the argument: `first([1, 2])` returns number or undefined; `first(["a"])` returns string or undefined.

Useful utility types include `Pick<T, K>` (select fields), `Omit<T, K>` (remove fields), `Partial<T>` (make fields optional), and `Record<K, V>` (map keys to values). The API client uses typed response shapes; Nest DTOs and Prisma types are also TypeScript contracts.

### Chapter 11: Async, promises, and concurrency

Network, database, queue, and file operations take time. A promise represents a result that may arrive later. `async` functions return promises. `await` makes the current function wait for one promise without freezing the whole Node.js process.

```ts
async function getTitle(url: string): Promise<string | undefined> {
  const response = await fetch(url);
  if (!response.ok) return undefined;
  const html = await response.text();
  return extractTitle(html);
}
```

`Promise<string | undefined>` describes the eventual return value. Each `await` is an asynchronous boundary. A thrown error rejects the promise and can be handled by a caller's `try/catch`.

`Promise.all()` starts independent operations together:

```ts
const pages = await Promise.all(urls.map((url) => fetchPage(url)));
```

That can be faster, but using it for 10,000 URLs at once can overload memory and the target website. Reigel controls this with BullMQ worker concurrency, host pacing, page limits, and render budgets.

### Chapter 12: Modules, imports, exports, and package scripts

`export` makes a function or class available to another file. `import` uses it. This is how code is split into focused modules.

```ts
// url-tools.ts
export function cleanUrl(url: string): string { return url.trim(); }

// crawler.ts
import { cleanUrl } from "./url-tools";
```

Package scripts are named commands defined in `package.json`. Examples: frontend `npm run dev`, backend `npm run start:dev`, backend `npm test`. Package dependencies are installed libraries; `next`, `react`, `@nestjs/core`, `bullmq`, and `@prisma/client` are examples in this repository.

### Chapter 12A: Node.js, the event loop, and environment

Node.js runs JavaScript outside a browser. Reigel's NestJS API and crawler workers run on Node.js. Node provides modules, networking, timers, process environment, and filesystem access. It is not the same runtime as the browser: browser globals such as `window` do not exist in a server worker.

JavaScript runs one piece of synchronous code at a time on an event loop. When code awaits network I/O, Node can work on other requests while the operating system waits for the response. When the promise settles, its continuation is scheduled to run. This is why `await fetch(url)` does not block the whole crawler, but CPU-heavy HTML processing or a synchronous infinite loop can still block that process.

Configuration comes from environment variables such as database URLs and API origins. Read them at startup, validate required values, and never commit secret values. Reigel's backend bootstrap and configuration modules are the starting points for understanding its runtime.

### Chapter 12B: HTML and CSS for React developers

React components ultimately produce HTML elements. Learn the common semantic elements: headings (`h1` through `h6`), paragraphs, lists, links, buttons, forms, labels, inputs, tables, and landmarks such as `main` and `nav`. Semantic HTML gives browsers and assistive technology useful meaning. Use a button for an action and an anchor for navigation.

CSS controls presentation: selectors choose elements, declarations set properties, and the cascade resolves competing rules. Layout commonly uses Flexbox for one-dimensional alignment and Grid for rows and columns. Reigel's reusable primitives and design tokens live in `growthx-ai-seo/src/components/ui/` and its styling configuration. When reading a JSX class name, search for its CSS/Tailwind rule and connect the visual effect to the markup.

```tsx
<main className="space-y-4">
  <h1>Website audit</h1>
  <button type="button" onClick={handleReCrawl}>Run audit</button>
</main>
```

The element names carry structure; `className` attaches styling; `onClick` connects interaction. A visible focus style and an accessible name help keyboard users operate the same control.

## Part 3: React

### Chapter 13: Components and JSX

React builds user interfaces from components. A component is usually a function that returns JSX. JSX looks like HTML but is JavaScript syntax compiled by the toolchain.

```tsx
function CrawlStatus({ status }: { status: string }) {
  if (status === "RUNNING") return <span>Crawling…</span>;
  if (status === "COMPLETED") return <span>Audit ready</span>;
  return <span>Waiting</span>;
}
```

The function receives props. The return value describes what React should render. Components can compose other components, which keeps pages organized.

Real example: `growthx-ai-seo/src/app/(dashboard)/website/page.tsx` composes Website Audit tabs, issue views, crawl history, and report components. Larger reusable UI lives under `src/components/`.

### Chapter 14: Props, state, and events

Props are read-only inputs from a parent. State is component-owned data that can change. An event handler runs when a user interacts.

```tsx
function StartButton({ domain }: { domain: string }) {
  const [starting, setStarting] = useState(false);

  async function handleClick() {
    setStarting(true);
    try {
      await api.startCrawl({ domain });
    } finally {
      setStarting(false);
    }
  }

  return <button onClick={handleClick} disabled={starting}>Run audit</button>;
}
```

`useState(false)` returns current state and a setter. Calling the setter schedules a re-render. `onClick` connects the button event to the handler. `disabled` uses state to prevent a second click while the request is in progress. The real `handleReCrawl()` in Website Audit also checks whether a crawl is already active and shows an error message if the request fails.

### Chapter 15: Lists, keys, forms, and conditional UI

Use `.map()` to render lists. Give each item a stable `key` so React can track it across updates.

```tsx
{issues.map((issue) => (
  <IssueRow key={issue.id} issue={issue} />
))}
```

Use controlled form inputs when React state owns the current value:

```tsx
const [domain, setDomain] = useState("");
<input value={domain} onChange={(event) => setDomain(event.target.value)} />
```

Conditional UI can use `if`, ternary (`condition ? A : B`), or `&&` for optional content. Always represent loading, empty, error, and success states. Reigel has shared components such as `QueryState` and `StatusNote` for these cases.

### Chapter 16: Hooks and effects

Hooks reuse component behavior. `useState` stores state; `useMemo` caches an expensive derived value until dependencies change; `useEffect` synchronizes with an external system after rendering.

```tsx
useEffect(() => {
  if (crawl.data?.status === "COMPLETED") {
    void history.refetch();
  }
}, [crawl.data?.status, history]);
```

The effect runs when the status or history reference changes. The dependency list matters: missing dependencies can leave stale values; unstable dependencies can cause repeated work. Do not use an effect for every calculation. In Website Audit, `useMemo()` derives health score and duration from API data; effects refresh queries when a crawl completes.

### Chapter 17: Context, custom hooks, and React Query

Context shares a value through a component tree without passing it through every layer. A custom hook packages reusable state/data behavior. React Query manages remote server data: caching, fetching, polling, retrying, and invalidation.

```ts
const crawl = useQuery({
  queryKey: ["latest-crawl", domain],
  queryFn: () => api.getLatestCrawl(domain),
  enabled: Boolean(domain),
  refetchInterval: (query) =>
    query.state.data?.status === "RUNNING" ? 3000 : false,
});
```

`queryKey` identifies the cached data. Include `domain` so sites do not share one cache entry. `queryFn` fetches the data. `enabled` suppresses the request until the domain exists. Polling every three seconds continues only while the crawl is running. Find the full implementation in `src/hooks/use-growthx.ts`.

Mutations write data. On success, invalidate the query keys whose values have become stale. Reigel's `invalidateWorkspaceTelemetry()` invalidates related dashboard/report data together so screens agree.

### Chapter 17A: State design, reducers, and refs

Keep state at the lowest component that needs it. If sibling components need the same state, move it to their nearest common parent and pass it down as props. This is called lifting state. Avoid copying remote server data into local state without a reason: React Query already owns the fetched-data cache.

For complex local transitions, `useReducer()` combines a state object with named actions such as `{ type: "started" }` and `{ type: "failed", message }`. A reducer is a pure function `(state, action) => nextState`; it makes transitions explicit and testable. `useRef()` persists a value between renders without asking React to render again when the value changes; use it for DOM references and timer IDs, not visible state.

Reigel's Website Audit keeps tab selection in the URL, active button/error state locally, and crawl status in React Query. That separation avoids competing copies of the same data.

### Chapter 17B: Effects, cleanup, accessibility, and tests

Effects that subscribe to sockets, browser events, or timers must clean up when dependencies change or a component unmounts. Otherwise duplicate listeners and memory leaks accumulate. Accessible controls need labels, keyboard behavior, visible focus, and semantic HTML: use a `<button>` for an action and a link for navigation.

Component tests should check user-visible behavior: given loading state, a loading indicator appears; given an error, the message is visible; clicking the button calls the action once. Reigel's end-to-end tests are under `growthx-ai-seo/e2e/`, and shared UI elements are under `src/components/ui/`.

## Part 4: Next.js 16

### Chapter 18: App Router, folders, routes, pages, and layouts

Reigel uses Next.js 16 App Router. Under `src/app`, a `page.tsx` creates a route. `layout.tsx` wraps child routes. A route group like `(dashboard)` organizes files without adding `dashboard` to the URL. `[token]` is a dynamic route segment. `route.ts` creates an HTTP route handler.

Examples in this app:

- `src/app/(dashboard)/website/page.tsx` is the Website Audit page.
- `src/app/(dashboard)/layout.tsx` wraps dashboard routes in the dashboard shell.
- `src/app/share/report/[token]/page.tsx` reads a dynamic share token.
- `src/app/api/cms/route.ts` is a Next.js HTTP handler.

Read the installed Next.js 16 guides in `growthx-ai-seo/node_modules/next/dist/docs/01-app/01-getting-started/`. This repository's `AGENTS.md` explicitly says this Next version has breaking changes; older training material can be wrong.

### Chapter 19: Server components and client components

Pages and layouts are Server Components by default. They can render on the server and keep secrets out of the browser. Add `"use client"` at the top of a file when it needs state, effects, click handlers, or browser APIs. Imports below that boundary become part of the client bundle.

Reigel's Website Audit page begins with `"use client"` because it reads URL search parameters, uses React Query, and handles clicks. The root layout can render metadata and wraps children with `Providers`. That provider is a client component because React Query has a browser cache.

Choose the smallest client boundary that supports the interaction. Do not mark a whole layout client-side just because one child needs a button.

### Chapter 20: Navigation, loading, errors, metadata, and forms

Use `next/link` for internal navigation and `useRouter()` for programmatic changes. `usePathname()` reads the current path; `useSearchParams()` reads the query string. Website Audit stores the selected tab in the URL so a tab can be bookmarked/shared.

App Router conventions include `loading.tsx` and `error.tsx` for route-level loading/error UI. Metadata can be exported from a layout/page. Reigel defines title, description, Open Graph, Twitter, and robots metadata in `src/app/layout.tsx`. Forms should validate user input on the server as well as provide client feedback.

### Chapter 21: Data fetching, caching, and route handlers

Next can fetch data in Server Components. Reigel's dashboard primarily uses React Query in Client Components to call its NestJS API. A Next route handler is defined by `route.ts` and exports methods such as `GET` or `POST`; it can act as a small backend-for-frontend endpoint.

Next.js 16 caching behavior is documented in the installed package guides; do not assume older default caching rules. The `growthx-ai-seo/src/app/api/` routes are concrete examples. The main crawler APIs remain in the NestJS package, not in Next route handlers.

### Chapter 21A: Environment variables and deployment

Only variables prefixed `NEXT_PUBLIC_` are intended for browser exposure; they are baked into the frontend build. Secrets belong in server-only environment variables. Reigel uses `NEXT_PUBLIC_API_URL` for the public backend address. Database passwords and provider credentials remain in backend/runtime settings.

Do not pass provider secrets through props to a Client Component. Build-time frontend settings must match the deployment: changing `NEXT_PUBLIC_API_URL` after building does not change the bundle already deployed.

**Practice:** Trace one route from its `page.tsx` to a query hook, API-client function, NestJS controller, then back to the displayed component.

## Part 5: Backend services and APIs

### Chapter 22: HTTP, JSON, REST, and status codes

HTTP is a request/response protocol. A request has a method (`GET`, `POST`, `PATCH`, `DELETE`), URL, headers, and sometimes a JSON body. The response has a status code, headers, and often JSON.

Reigel's frontend `api.startCrawl()` posts JSON to `/api/crawls/start`. The request asks the backend to create work; the response returns a job ID. It does not wait for the full crawl. `GET` reads data; `POST` commonly starts or creates work; `PATCH` updates fields; `DELETE` removes or cancels resources.

Common status groups: 2xx success, 3xx redirect, 4xx caller/request issue, 5xx server issue. In crawler results, an HTTP status from the target website is distinct from the backend API status sent to the dashboard.

### Chapter 23: NestJS modules, controllers, services, and DI

NestJS organizes features into modules. Controllers handle HTTP routes. Services contain reusable logic. Providers are classes Nest can instantiate and inject. Dependency injection means the controller asks for `CrawlerService` instead of constructing it itself.

```ts
@Controller("api")
export class ExampleController {
  constructor(private readonly crawler: CrawlerService) {}

  @Post("example")
  run() { return this.crawler.startExample(); }
}
```

Decorators register the route. The real `CrawlerModule` wires `CrawlController`, `CrawlerService`, `CrawlerProcessor`, fetch services, discovery, inventory, and other dependencies. `AppModule` composes feature modules into the application.

Trace real request: `CrawlController` start endpoint -> `CrawlerService.startCrawlJob()` -> Prisma job row -> `QueueService.addCrawlJob()`.

### Chapter 24: Validation, authentication, and authorization

Authentication asks who the caller is. Authorization asks what they can do. A valid JWT is not enough to read every workspace. Reigel uses JWT guards and organization context checks, and its main entry point configures validation pipes.

Validate all client input at runtime. TypeScript's `domain: string` does not prove the submitted JSON really contains a safe domain. The backend checks website ownership/verification, scope, limits, and public URL constraints before crawling. Public URL fetches also require SSRF protection against internal IPs and dangerous redirects.

In the controller, inspect guards, `assertAccess`, and `websiteForCaller()` before changing a route. Never return an entire Prisma row if it may contain secrets; use explicit selects/DTOs.

### Chapter 25: Dependency injection, services, and tests

Keep a controller thin: parse/validate request, authorize, call service, return response. A service can depend on Prisma, queue, and other providers. Unit tests can construct it with mocked dependencies; integration tests exercise multiple real parts.

Reigel backend tests live beside source as `*.spec.ts`. Crawl fixture tests use a real local HTTP server to test redirects, content types, robots, and browser rendering. This teaches an important principle: test the boundary behavior that the code actually depends on, not just a mock that cannot represent it.

## Part 6: PostgreSQL and Prisma

### Chapter 26: Relational database concepts

PostgreSQL stores durable data in tables. Rows are records; columns are fields. Primary keys uniquely identify rows. Foreign keys connect records. A one-to-many relation means one crawl has many pages. An index speeds up lookup but costs disk and write work. A constraint prevents invalid/duplicate state.

Reigel's central relation is:

```text
Website -> CrawlJob -> Page -> Issue
                     -> CrawlFrontier
```

A `Page` belongs to a particular crawl. Keeping per-crawl snapshots lets Reigel compare history rather than overwrite what it saw before.

### Chapter 27: SQL you need to read this product

```sql
SELECT url, status_code
FROM "Page"
WHERE "crawlJobId" = 'job-id'
  AND status_code < 400
ORDER BY "crawledAt" ASC
LIMIT 50;
```

`SELECT` chooses columns; `FROM` chooses a table; `WHERE` filters; `ORDER BY` sorts; `LIMIT` caps rows. A `JOIN` combines related tables. `INSERT` adds, `UPDATE` changes, and `DELETE` removes rows. Transactions group writes. Unique constraints protect identity under concurrent requests.

Learn enough SQL to inspect `WHERE`, joins, counts, ordering, null handling, and transactions in the actual database queries.

### Chapter 28: Prisma schema and generated client

Prisma schema describes models and relations; Prisma Client is generated TypeScript code for querying them.

```prisma
model CrawlJob {
  id     String @id @default(uuid())
  status String @default("PENDING")
  pages  Page[]
}

model Page {
  id         String   @id @default(uuid())
  crawlJobId String
  crawlJob   CrawlJob @relation(fields: [crawlJobId], references: [id], onDelete: Cascade)
}
```

`Page[]` means a crawl job has many pages. `crawlJobId` is the foreign key. `@relation` explains how the columns connect. The real schema is in `growthx-ai-crawler/prisma/schema.prisma` and includes indexes, evidence fields, enums, and many product models.

### Chapter 29: Prisma queries, filters, and transactions

```ts
const job = await prisma.crawlJob.create({
  data: { websiteId, status: "PENDING", depthLimit: 5 },
});

const pages = await prisma.page.findMany({
  where: { crawlJobId: job.id, statusCode: { lt: 400 } },
  orderBy: { crawledAt: "asc" },
});
```

`create()` inserts a row and returns it. `findMany()` returns matching rows. `where` filters; `orderBy` sorts. Prisma types check model names/fields while coding. Use transactions when multiple related database operations must commit together. Reigel uses transaction locks and unique keys to prevent two concurrent requests from reserving the same audit.

### Chapter 30: Migrations and safe schema change

Editing `schema.prisma` does not update an existing production database by itself. A migration is a versioned SQL change. Review the migration, deploy it with the app revision, and consider old rows, defaults, rollback, and worker compatibility. Follow `growthx-ai-crawler/README.md` and `docs/operations/move-server.md`; never patch only a live database.

### Chapter 30A: Indexes, constraints, joins, and transactions

An index speeds up lookups by selected columns such as `crawlJobId` or `url`, but costs storage and makes writes slightly slower. A unique constraint prevents duplicate identities even when two workers race. Foreign keys prevent child rows pointing at nonexistent parents. SQL `NULL` means unknown/absent and must be queried with `IS NULL`, not `= NULL`.

Transactions make a group of writes commit or roll back together. Reigel uses transactions for related reservations and state changes. For slow queries, inspect selected columns, filters, joins, counts, indexes, and row volume before adding an index blindly.

## Part 7: Redis and BullMQ

### Chapter 31: What Redis is and how Reigel uses it

Redis is a fast in-memory data store with keys and data structures. It is not the primary relational history database. Reigel uses Redis for BullMQ's queue data and shared, expiring crawl state such as claims, visited URLs, counters, and crawl settings. Multiple worker processes can see the same Redis key; a JavaScript `Map` is private to one process.

```text
Key:   job:abc:pending_tasks
Value: 12
```

`SET key value` writes; `GET key` reads; `INCR`/`INCRBY` increment atomically; `EXPIRE` sets a lifetime; hashes store named fields. Atomic means Redis performs the command as one operation, so two workers do not overwrite each other's increments.

Read `CrawlJobState` for `job:<id>:crawl_state`, and `QueueService` for Redis counters. It falls back to local memory when Redis is unavailable, but local memory cannot be shared across separate workers or survive process restart.

### Chapter 32: Redis persistence, expiration, and eviction

Redis can persist data using its configured persistence mode, but queue correctness also depends on server configuration. Expiration removes temporary state after a chosen time. Eviction policy can remove keys when memory is full. BullMQ keys must not be evicted as if they were disposable cache entries; Reigel expects `noeviction` and configures it in deployment files.

A lost queue lock or pending counter can strand work or finish a crawl too early. Keep secrets out of logs and do not manually delete production queue keys to “fix” a stuck task without understanding what data they hold.

### Chapter 32A: Redis data structures

Redis strings store simple values/counters. Hashes store named fields. Sets store unique members; sorted sets store unique members ordered by score. Lists are ordered queues/stacks. A set answers “have we seen this normalized URL?”; a string counter answers “how many tasks remain?”; a hash can hold named crawl statistics. BullMQ builds its queue machinery from Redis data structures.

Namespace keys with a crawl ID so unrelated crawls cannot collide. Keep a TTL for temporary state. Choose PostgreSQL when the data is durable product history; choose Redis when the data coordinates fast shared work or temporary state.

### Chapter 32B: Atomicity, locks, and TTL

Redis commands such as `INCRBY` are atomic individually. A separate `GET`, calculation, and `SET` sequence is not atomic: another worker can change the value in between. Use atomic commands, Lua scripts, or a database transaction for shared invariants.

A lock should have a unique owner token and an expiry. Release it only if the stored token still belongs to the current owner; otherwise the old owner might delete a newer owner's lock. A TTL allows recovery after a crashed owner, but a TTL that is too short can expire while work is still active. Reigel's fair dispatcher uses a compare-and-delete lock pattern.

### Chapter 33: BullMQ concepts: queue, producer, worker, job

BullMQ is a Redis-backed job system. A producer adds work. A queue stores it. A worker claims and executes it. A job payload contains the data required to do that work.

Reigel has `crawl-jobs`, `page-fetch`, and optionally `page-render` queues. `CrawlerProcessor` constructs workers; `QueueService` creates queues and adds jobs; `CrawlerService` processes job payloads. The HTTP request returns while the queue work continues.

```ts
await pageFetchQueue.add("fetch-url", {
  jobId,
  websiteId,
  domain,
  targetUrl,
  depth: 1,
  maxDepth: 10,
  rateLimitDelayMs: 500,
});
```

The job name describes the action; the payload contains its inputs. In production these shapes are `PageFetchPayload` and `CrawlJobPayload`.

### Chapter 34: Retries, backoff, locks, and idempotency

Retries help with temporary network or process failures. Exponential backoff waits longer after repeated failures. A worker lock says which worker owns the job for now; if it expires, BullMQ can run the job again. Therefore one task may execute more than once.

Idempotency means repeated execution has one logical effect. Reigel assigns a `taskId` and makes settlement idempotent so a duplicate worker completion cannot decrement the pending counter twice. Unique database keys and atomic claims also prevent duplicate page rows/work.

The queue service pre-increments the pending-task counter by the whole batch before adding tasks. Without that ordering, a fast worker could finish task one, observe a zero counter, and complete the crawl before tasks two through N were queued. Read `bulkAddPageFetchTasks()` and its tests to understand the race.

### Chapter 35: Concurrency and fair scheduling

Concurrency is how many tasks run at once. More concurrency can increase speed, but it also consumes memory and pressures the target host. Browser rendering is especially expensive. Reigel separately limits page worker concurrency, render slots, host request rates, tenant/site shares, and crawl budgets.

When `CRAWL_FAIR_SCHEDULING=true`, `FairCrawlDispatcher` claims rows from the database frontier and feeds only a bounded window into BullMQ. This prevents one large site from filling the entire shared queue. A database frontier is inventory; BullMQ is executable work.

### Chapter 35A: Job lifecycle, retry, and graceful shutdown

A queued job moves through states such as waiting, active, completed, failed, delayed, or stalled. A worker claims it under a time-limited lock, runs a processor, then records the result. If the worker exits or stops renewing its lock, BullMQ may run the job again. Workers should stop cleanly during shutdown so active work and Redis connections are not abandoned.

Retry only when a later attempt can plausibly succeed. A DNS timeout or HTTP 503 may be transient; an invalid URL is not. Store a stable task identity and make writes/settlement idempotent because a retry is another execution of the same logical task.

Reigel's `CrawlerProcessor` waits for queue initialization before creating workers. Redis connects asynchronously; if a worker checks too early, it may see no connection and never start even though the API later enqueues jobs. That is a useful real example of startup lifecycle ordering.

### Chapter 35B: Back pressure and fairness

Back pressure means limiting how fast work is produced to match worker capacity. One page may reveal thousands of links. Adding every URL to a shared queue immediately can overwhelm Redis and make another customer wait behind the backlog. A bounded dispatcher keeps the durable frontier in PostgreSQL and only a manageable window in BullMQ.

Fairness shares worker slots across tenants/sites. Host pacing protects the target website; tenant fairness protects other customers. They solve different problems. `FairCrawlDispatcher` implements a bounded tenant/site turn when enabled.

## Part 8: Web crawling

### Chapter 36: How crawler discovery works

A crawler starts with a seed URL. It reads `robots.txt` and sitemap declarations, follows sitemap indexes, and later extracts links from fetched pages. Each discovery source is recorded. A sitemap URL is a candidate, not proof that the page is online or indexable.

`DiscoveryService` owns robots/sitemap discovery. `CrawlerService.processCrawlJob()` seeds work. `CrawlEngine` is a smaller in-memory end-to-end implementation useful for understanding and testing the sequence.

### Chapter 37: URL normalization, scope, deduplication, and crawl traps

Different URL spellings can lead to the same page. Reigel's `normalizeUrl()` lowercases the host, removes fragments, default ports, and known tracking parameters, sorts remaining query parameters, and applies a slash policy. It preserves path case and meaningful parameters.

```ts
const seen = new Set<string>();
const normalized = normalizeUrl(rawUrl);
if (!normalized) return;       // not an HTTP page URL
if (seen.has(normalized)) return; // duplicate
seen.add(normalized);
```

The crawler also checks same-site scope, allowed file/content types, parameter traps, depth, and page budget. These checks prevent external URLs, PDFs, tracking variants, and infinite calendars from becoming unbounded work.

### Chapter 38: Frontier and breadth-first search

The frontier is the set of discovered URLs waiting to be processed, with depth/source/state. Breadth-first search processes shallow pages before deeper pages. A queue naturally implements BFS: remove the earliest/shallowest item, process it, append newly found links.

Persisted frontier rows support recovery and explain URLs that were skipped or not reached. The `CrawlFrontier` model, `FrontierService`, `UrlInventoryService`, and `CrawlJobState` each cover related but different pieces; read `crawler-learning-guide.md` references carefully rather than assuming one in-memory queue is the whole system.

### Chapter 39: HTTP fetching, redirects, robots, and politeness

Fetch means send an HTTP request and record the actual response or transport failure. Redirect chains record each hop. Robots policy tells automated agents what paths they are asked to crawl; it is separate from a page's indexability. Host pacing waits between requests. Retry/backoff should be limited to errors likely to be temporary.

Security matters: a public URL crawler is an SSRF boundary. Validate host/IP destinations and redirects so a user cannot make the server request localhost, private networks, metadata services, or internal services. Reigel's `modules/security/ssrf.ts` provides the policy.

### Chapter 40: Static HTML and browser rendering

Static fetch downloads HTML without running JavaScript. A browser render uses Playwright/Chromium to execute scripts and inspect the final DOM. Rendering costs more CPU, memory, and time, so it is selectively escalated and budgeted.

`FetchService` records raw HTML and rendered HTML separately, plus evidence about what changed. `page-extract.ts` reads the rendered result when rendering succeeded. If a shell cannot be rendered, the correct state is incomplete/unknown assessment, not fabricated missing title/content claims.

### Chapter 41: Extraction and issue rules

Extraction turns HTML into structured facts: title, meta description, headings, canonical, robots tags, links, images, JSON-LD, and main text. Cheerio parses HTML. Specialized analyzers handle links, images, schema, content, and performance.

An issue rule interprets evidence. Example: if a response is readable HTML and title is absent, report `MISSING_TITLE`. If fetch failed, there is no evidence about the title, so report fetch failure and stop content checks. `issue-rules.ts` demonstrates this early-return pattern; production `IssueEngineService` persists issues with severity, confidence, evidence, and stable identity.

### Chapter 42: Crawl completion, coverage, and health score

Discovered, queued, attempted, successful, blocked, unreachable, and indexed are different counts. A crawl may reach its configured limit and still complete with partial coverage. `computeCrawlSummary()` reconciles these populations. The health score in `issues/health-score.util.ts` is a deterministic product score; it is not a direct prediction of search ranking or revenue.

## Part 9: The full Reigel request and data journey

### Chapter 43: Click to stored crawl

```text
Website Audit button
 -> handleReCrawl() in growthx-ai-seo/src/app/(dashboard)/website/page.tsx
 -> api.startCrawl() in growthx-ai-seo/src/lib/api-client.ts
 -> POST /api/crawls/start in CrawlController
 -> access/quota/scope checks
 -> CrawlerService.startCrawlJob()
 -> Prisma creates CrawlJob
 -> QueueService adds crawl-jobs task
 -> CrawlerProcessor worker calls processCrawlJob()
```

This is a good first full-stack trace. At each arrow ask what data is passed, what can fail, and what the caller receives.

### Chapter 44: A worker processes one page

```text
page-fetch job payload
 -> reject stale/cancelled work and enforce limits
 -> normalize and claim URL
 -> host pacing
 -> FetchService static request
 -> maybe hand off to page-render/Playwright
 -> interpret HTTP vs network error
 -> extract HTML evidence
 -> compute indexability and issues
 -> persist Page, links, images, schemas, issues, inventory
 -> discover internal links and queue next tasks
 -> settle task exactly once
```

The key learning is separation of responsibilities. The queue transports work; the fetcher observes a site; extractors read facts; issue rules interpret facts; Prisma persists them; the UI reads summaries.

### Chapter 45: Practice projects in increasing difficulty

1. Write a status classifier using `if/else` and test 200, 302, 404.
2. Normalize five URLs and explain which should deduplicate.
3. Parse a title and H1 list from a small HTML string with Cheerio.
4. Add a pure function that decides if a status is a redirect; write table-driven tests.
5. Trace a React Query polling hook and draw its state transitions.
6. Write a scratch Prisma query and translate it into equivalent SQL.
7. Draw producer -> queue -> worker -> retry for one page task.
8. Explain what happens to a page task when a worker crashes after fetching but before saving.
9. Add a focused test proving a fetch failure does not generate `MISSING_TITLE`.
10. Trace a real crawl from click to final displayed count without skipping a layer.

## Part 10: How to continue learning

### Suggested 12-week plan

| Week | Focus | Reigel reading |
|---|---|---|
| 1 | Values, variables, operators, conditions | `url-normalizer.ts` |
| 2 | Loops, arrays, objects, functions | `crawl-engine.ts` |
| 3 | Errors, modules, debugging | `fetch-error.ts`, unit specs |
| 4 | TypeScript types, unions, generics | `fetch.service.ts` interfaces |
| 5 | Promises, async/await, concurrency | `crawler.service.ts` |
| 6 | React components, props, state, events | Website Audit route and tabs |
| 7 | Hooks, React Query, forms, errors | `use-growthx.ts`, `providers.tsx` |
| 8 | Next.js App Router | installed Next 16 guides + `src/app` |
| 9 | HTTP, NestJS, auth, DI | `crawl.controller.ts`, `crawler.module.ts` |
| 10 | SQL, PostgreSQL, Prisma | schema, queries, migrations |
| 11 | Redis, BullMQ, idempotency | `queue.service.ts`, `crawler.processor.ts` |
| 12 | Crawler end-to-end | discovery, fetch, extract, rules, summary |

### How to know you understand a topic

You can explain the idea without copying a definition; predict normal and failure outputs; point to its Reigel implementation; explain why the code is in that layer; and describe one test that would catch a regression. If you can only name the library, keep studying the actual call path.

## Part 11: Repository reference and rules

### Essential files

| Topic | Start here |
|---|---|
| Frontend route | `growthx-ai-seo/src/app/(dashboard)/website/page.tsx` |
| React Query | `growthx-ai-seo/src/hooks/use-growthx.ts` |
| API client | `growthx-ai-seo/src/lib/api-client.ts` |
| Next root layout | `growthx-ai-seo/src/app/layout.tsx` |
| React Query provider | `growthx-ai-seo/src/components/providers.tsx` |
| Backend bootstrap/modules | `growthx-ai-crawler/src/main.ts`, `src/app.module.ts` |
| Crawl HTTP endpoints | `growthx-ai-crawler/src/modules/crawler/crawl.controller.ts` |
| Crawl orchestration | `growthx-ai-crawler/src/modules/crawler/crawler.service.ts` |
| Queue and Redis | `growthx-ai-crawler/src/modules/queue/queue.service.ts` |
| Queue workers | `growthx-ai-crawler/src/modules/crawler/crawler.processor.ts` |
| Shared crawl state | `growthx-ai-crawler/src/modules/crawler/crawl-job-state.ts` |
| URL normalization | `growthx-ai-crawler/src/modules/crawler/url/url-normalizer.ts` |
| Fetch/render | `growthx-ai-crawler/src/modules/crawler/fetch/fetch.service.ts` |
| HTML extraction | `growthx-ai-crawler/src/modules/crawler/page-extract.ts` |
| Indexability | `growthx-ai-crawler/src/modules/crawler/indexability.ts` |
| Issue rules | `growthx-ai-crawler/src/modules/crawler/issue-rules.ts` |
| Database model | `growthx-ai-crawler/prisma/schema.prisma` |

### Commands to learn the repo

```bash
# Backend
cd growthx-ai-crawler
npm run start:dev
npm test -- --runInBand src/modules/crawler/crawl-engine.spec.ts
npx tsc --noEmit

# Frontend
cd ../growthx-ai-seo
npm run dev
npm run typecheck
npm run lint
```

Use a local fixture or unit test for exercises. Do not use live customer websites as an unplanned experiment. Read the installed Next.js 16 docs under `growthx-ai-seo/node_modules/next/dist/docs/` before changing Next-specific code. Read `growthx-ai-seo/AGENTS.md` before UI changes and `docs/operations/move-server.md` before infrastructure moves. Keep secrets outside Git; make fixes in this repository first.

### Further reading

- [Repository architecture map](../sprint-1/step-0-codebase-map.md)
- [Crawler reliability](../crawler/reliability.md)
- [Crawler v2 architecture](../crawler/v2-architecture-report.md)
- [Distributed scaling](../crawler/distributed-scaling-architecture.md)
- [Crawl evidence integrity](../operations/crawl-evidence-integrity.md)
- [Server move runbook](../operations/move-server.md)
- [Frontend design system](../../growthx-ai-seo/docs/design-system.md)
