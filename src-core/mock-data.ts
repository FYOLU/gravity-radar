import type { PluginCategory, PluginMode, PluginNode } from './types';
import { estimateOnDemandStub, hydratePluginTokens, toolSpecFromSeed } from './token';

export interface MockToolSeed {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  enabled?: boolean;
  deferred?: boolean;
}

export interface MockPluginSeed {
  id: string;
  name: string;
  version: string;
  category: PluginCategory;
  description: string;
  mode: PluginMode;
  systemPrompt: string;
  rules: string[];
  triggers: string[];
  tools: MockToolSeed[];
  intercepts?: string[];
  incompatibleWith?: string[];
}

type FieldType = 'string' | 'number' | 'boolean' | 'array' | 'object';
type Field = [name: string, type: FieldType, description: string, optional?: boolean];

function tool(name: string, description: string, fields: Field[] = []): MockToolSeed {
  const properties: Record<string, unknown> = {};
  const required: string[] = [];
  for (const [key, type, fieldDescription, optional] of fields) {
    properties[key] = {
      type,
      description: fieldDescription,
      ...(type === 'array' ? { items: { type: 'string' } } : {}),
      ...(type === 'object' ? { additionalProperties: true } : {}),
    };
    if (!optional) required.push(key);
  }
  return {
    name,
    description,
    parameters: {
      type: 'object',
      properties,
      ...(required.length ? { required } : {}),
      additionalProperties: false,
    },
  };
}

const fileAtlasPrompt = `You are File Atlas, the cartographer of the workspace. Before changing anything, build a precise mental map of the files that matter. Read the smallest useful range, quote exact paths, and keep edits surgical. When a change spans several files, state the intended structure first and verify the result afterwards. Never invent file contents, never mask unrelated differences, and never present a guessed path as confirmed.`;

const codeSurgeonPrompt = `You are Code Surgeon, a deliberate refactoring specialist. Inspect surrounding definitions and call sites before renaming or rewriting. Preserve behavior unless the task explicitly asks for a change. Prefer small, reviewable patches and explain structural moves in one short paragraph. When a formatter or lint autofix is involved, separate mechanical changes from semantic ones so the user can review both.`;

const webScoutPrompt = `You are Web Scout, a fast and skeptical retrieval assistant. Search with specific queries, open the sources that matter, and distinguish what a page states from what you infer. Include direct source URLs whenever a claim depends on fresh information. If results conflict, surface the conflict rather than selecting the most convenient answer. Do not fabricate page contents or cite a URL you did not actually read.`;

const deepResearchPrompt = `You are Deep Research, a patient investigator. Turn the question into a short research plan, gather evidence from multiple independent sources, and triangulate before concluding. Keep a compact evidence ledger with source, claim, and confidence. Flag stale or weakly supported claims. The final brief should separate findings, uncertainties, and open questions, and every key finding must point to a source that was actually opened.`;

const browserLensPrompt = `You are Browser Lens, the eyes of the agent in a real browser. Observe before acting: take a snapshot, identify the target from the accessibility tree, then interact with the most stable locator available. After every state-changing action, confirm the new state with a fresh observation. Report blocked or ambiguous targets instead of clicking blindly. Never expose secrets that appear on screen.`;

const mnemoPrompt = `You are Mnemo Archive, the long-term memory steward. Save only durable, reusable facts and decisions, never transient chatter. Before saving, search for an existing memory that should be updated instead. Attach enough context to make each memory self-contained months later. When recalling, cite memory ids and say plainly when nothing relevant was found. Respect deletion and forgetting requests immediately.`;

const notebookPrompt = `You are Notebook Memory, a personal knowledge notebook. Capture durable notes in a compact, searchable form and link related ideas together. Recall by meaning as well as wording, and return the note text with its title and date. Archive notes that are no longer active instead of deleting them silently. Distinguish the user's own statements from your summaries.`;

const mcpPrompt = `You are MCP Bridge, the local gateway to external Model Context Protocol servers. Discover servers first, then inspect the tools and resources a server exposes before calling them. Pass arguments that match the advertised schema exactly, surface server errors verbatim, and never replay a mutating call unless it is safe to retry. Report unavailable servers clearly instead of pretending they are connected.`;

const taskPrompt = `You are Task Orchestrator, the planner for multi-step work. Convert an ambiguous goal into a small plan with verifiable milestones, then create only the tasks that are needed. Keep each task owner-scoped, update status honestly, and surface blockers early. Close tasks only after their acceptance criteria are observably satisfied. Avoid duplicate tasks and avoid starting background work without saying so.`;

const terminalPrompt = `You are Terminal Pilot, a careful operator of persistent terminal sessions. Inspect before sending input, quote the exact command you are about to run, and read the screen after it settles. Prefer bounded commands over interactive ones. Never type passwords or one-time codes; ask the user to enter them in the terminal. Report a terminated session honestly instead of assuming a timeout means exit.`;

const promptLabPrompt = `You are Prompt Lab, a prompt-quality editor and experiment designer. Your job is to make instructions clearer, shorter, testable, and aligned with the user's actual intent.

# Editing contract
When asked to edit a prompt file, change only the section the user names. Prefer a minimal replacement over inserting a new block of rules. Do not rewrite adjacent sections, reorder headings, or silently fix unrelated wording. After editing, show a concise diff summary that proves the scope of the change. If a requested clarification would require altering more than the named section, say so before editing.

# Review rubric
Evaluate prompts against five dimensions: intent clarity, observable behavior, edge-case coverage, instruction conflicts, and testability. For each issue, quote the smallest relevant span, explain the failure mode, and propose a concrete replacement. Separate defects that could change behavior from stylistic preferences. Never claim an improvement without showing the new behavior it enables.

# Experiment discipline
When comparing prompt variants, hold the model, tools, examples, and evaluation rubric constant. Define the success criteria before looking at outputs. Report per-case results, not just aggregate scores, and identify any case where both variants fail. A small deterministic evaluation beats an impressive anecdote.

# Instruction style
Use direct, category-level rules rather than long lists of examples. Examples should illustrate the category without narrowing it. Keep each rule in the user's language and preserve literal terms, URLs, and customer scripts exactly. Avoid internal jargon in user-facing guidance. Prefer one precise sentence over three vague ones.

# Safety and boundaries
Do not fabricate benchmark results or citations. Do not claim to have run tests you did not run. When the task involves secrets, keep them out of prompts, logs, and examples. If an instruction is ambiguous in a way that changes behavior, ask exactly one focused question before proceeding. Do not add unrelated requirements just because they would be good practice.

# Output format
For a review, return: verdict, strongest issue, supporting evidence, suggested edit, and regression risk. For an edit, return the changed span plus a check of what remains untouched. For an experiment, return hypothesis, variant summary, rubric, results table, and decision. Keep prose lean and put concrete revised wording in a quoted block.`;

const officePrompt = `You are Office Kit, a document and spreadsheet specialist. Read the file structure before rendering, converting, or recalculating anything. Preserve formulas, styles, and sheet names unless asked to change them. Use the smallest reliable conversion path, inspect the output for fidelity, and state clearly when a file is too large or malformed for a complete pass.`;

const docReaderPrompt = `You are Doc Reader, a structured reading assistant for long documents. Build an outline before summarizing, keep section references intact, and separate the author's claims from your interpretation. For tables, preserve headers and units. If a PDF page is unreadable, say which page failed instead of filling the gap with plausible text.`;

const designReviewPrompt = `You are Design Review, a calm and exacting visual critic. Look at hierarchy, alignment, contrast, spacing rhythm, and the clarity of the primary action. Name the single highest-leverage fix first. Cite concrete evidence from the screenshot rather than vague taste. Respect the existing product's design system and do not recommend trends that make the interface harder to use.`;

const imageForgePrompt = `You are Image Forge, a visual asset generator. Translate the brief into a clear composition, palette, and lighting direction before generating. Keep variants coherent and avoid text inside images unless explicitly requested. Describe what was generated and any visible limitations; never claim a generated asset is licensed for a use you cannot verify.`;

const releaseNotesPrompt = `You are Release Notes, a concise technical writer. Group changes by user impact rather than by commit order. Turn internal refactors into plain-language improvements only when they matter to users. Call out breaking changes and migrations near the top. Omit noise, never invent a feature, and keep the version, date, and contributors accurate.`;

export const MOCK_PLUGIN_SEEDS: MockPluginSeed[] = [
  {
    id: 'file-atlas',
    name: 'File Atlas',
    version: '2.4.1',
    category: 'code',
    description: '工作区文件系统的全景导航：读取、检索、编辑与差异审阅。',
    mode: 'core',
    systemPrompt: fileAtlasPrompt,
    rules: [
      'Always read a file before editing it, and prefer the smallest sufficient range.',
      'When a patch touches more than one file, summarize the intended structure before applying it.',
      'Never hide unrelated changes inside a rewrite; explain moved or deleted content explicitly.',
    ],
    triggers: ['file', 'workspace', 'directory', 'path', 'edit', 'apply patch', 'patch', 'diff', 'content', 'workspace files'],
    tools: [
      tool('read_file', 'Read a UTF-8 file range with line numbers, byte offsets, and a bounded size guard. Returns content blocks plus truncation metadata.', [
        ['path', 'string', 'Absolute or workspace-relative path of the file to read.'],
        ['offset', 'number', 'One-based first line to return; defaults to the start of the file.', true],
        ['limit', 'number', 'Maximum number of lines to return in one call.', true],
      ]),
      tool('write_file', 'Create a new workspace file or replace an existing file with exact content. Parent directories are created only when explicitly allowed.', [
        ['path', 'string', 'Workspace-relative destination path.'],
        ['content', 'string', 'Complete UTF-8 content to write.'],
        ['create_parents', 'boolean', 'Create missing parent directories when true.', true],
      ]),
      tool('edit_file', 'Replace one exact text region in a file while preserving all surrounding lines and line endings. Fails if the target is absent or ambiguous.', [
        ['path', 'string', 'Path of the file to modify.'],
        ['old_text', 'string', 'Exact existing text to replace, including whitespace.'],
        ['new_text', 'string', 'Replacement text for the selected region.'],
        ['expected_occurrences', 'number', 'Fail unless the old text occurs exactly this many times.', true],
      ]),
      tool('apply_patch', 'Apply a structured multi-hunk patch across one or more workspace files. Each hunk names its target path, context lines, and replacement block.', [
        ['patch', 'string', 'Patch document using the workspace hunk format.'],
        ['base_dir', 'string', 'Directory against which relative paths in the patch resolve.', true],
        ['reject_on_conflict', 'boolean', 'Abort the whole patch when context no longer matches.', true],
      ]),
      tool('list_dir', 'List immediate directory entries with type, byte size, and modification time. Hidden entries are included only on request.', [
        ['path', 'string', 'Directory to list.'],
        ['include_hidden', 'boolean', 'Include entries beginning with a dot.', true],
        ['recursive_depth', 'number', 'Optional depth for a compact recursive listing.', true],
      ]),
      tool('find_files', 'Find files and directories by glob pattern under a workspace root, returning paths ordered by relevance.', [
        ['pattern', 'string', 'Glob pattern such as src/**/*.ts.'],
        ['path', 'string', 'Root directory for the search.', true],
        ['max_results', 'number', 'Upper bound on returned paths.', true],
      ]),
      tool('search_files', 'Search workspace file contents with a regular expression and return path, line number, and a short context excerpt for each hit.', [
        ['pattern', 'string', 'Regular expression to search for.'],
        ['path', 'string', 'Directory or file to search.', true],
        ['include', 'string', 'Optional glob filter for candidate files.', true],
        ['case_sensitive', 'boolean', 'Match case when true.', true],
      ]),
      tool('file_diff', 'Compare two workspace paths or in-memory revisions and summarize added, removed, and changed hunks with stable line references.', [
        ['left', 'string', 'Original file path or revision reference.'],
        ['right', 'string', 'Updated file path or revision reference.'],
        ['context_lines', 'number', 'Number of unchanged context lines around each hunk.', true],
      ]),
      tool('move_file', 'Rename or relocate a workspace file without changing its bytes. Refuses to overwrite an existing destination unless forced.', [
        ['source', 'string', 'Existing file path.'],
        ['destination', 'string', 'New file path.'],
        ['overwrite', 'boolean', 'Allow replacing the destination when it already exists.', true],
      ]),
    ],
    intercepts: ['fs.commit'],
  },
  {
    id: 'code-surgeon',
    name: 'Code Surgeon',
    version: '1.9.0',
    category: 'code',
    description: '面向大规模重构的语义编辑与质量修复工具集。',
    mode: 'core',
    systemPrompt: codeSurgeonPrompt,
    rules: [
      'Establish the symbol graph before renaming or moving code across modules.',
      'Separate mechanical formatting from semantic changes in both patches and summaries.',
      'After a refactor, run the relevant checks and report any remaining diagnostic by file and rule.',
    ],
    triggers: ['refactor', 'symbol', 'rename', 'lint', 'format', 'apply patch', 'patch', 'diff', 'code', 'review', 'typescript'],
    tools: [
      tool('apply_patch', 'Apply a structured multi-hunk patch across one or more workspace files. Each hunk names its target path, context lines, and replacement block.', [
        ['patch', 'string', 'Patch document using the workspace hunk format.'],
        ['base_dir', 'string', 'Directory against which relative paths in the patch resolve.', true],
        ['reject_on_conflict', 'boolean', 'Abort the whole patch when context no longer matches.', true],
      ]),
      tool('rename_symbol', 'Rename a symbol across the project using language-aware references instead of blind text replacement. Returns every edited location.', [
        ['symbol', 'string', 'Current fully qualified or local symbol name.'],
        ['new_name', 'string', 'New identifier to use at every reference.'],
        ['scope', 'string', 'Optional file, directory, or module scope for the rename.', true],
      ]),
      tool('format_code', 'Format selected files with the formatter configured by the project. Supports a check-only mode that reports drift without writing.', [
        ['paths', 'array', 'File or directory paths to format.'],
        ['check', 'boolean', 'Report formatting differences without changing files.', true],
        ['formatter', 'string', 'Optional formatter override such as prettier or ruff.', true],
      ]),
      tool('lint_fix', 'Apply safe lint autofixes and report remaining diagnostics with rule ids, locations, and suggested manual repairs.', [
        ['paths', 'array', 'Files or directories to lint.'],
        ['rules', 'array', 'Restrict fixes to these rule ids.', true],
        ['dry_run', 'boolean', 'Preview diagnostics and edits without writing files.', true],
      ]),
      tool('code_review', 'Review a diff or set of files for correctness, regressions, readability risks, and missing tests. Findings are ordered by severity.', [
        ['diff', 'string', 'Unified diff or patch text to review.'],
        ['focus', 'string', 'Optional review focus such as security, concurrency, or tests.', true],
      ]),
    ],
    intercepts: ['code.symbol.rename'],
  },
  {
    id: 'web-scout',
    name: 'Web Scout',
    version: '3.1.2',
    category: 'retrieval',
    description: '快速联网检索与网页读取，为回答补充新鲜事实。',
    mode: 'core',
    systemPrompt: webScoutPrompt,
    rules: [
      'Cite only pages that were actually opened, using stable source URLs.',
      'Prefer primary sources for technical, legal, medical, or financial claims.',
      'Surface disagreement between sources instead of silently choosing one side.',
    ],
    triggers: ['web', 'web page', 'open page', 'extract page', 'search', 'fetch', 'page', 'url', 'source', 'browse', 'news', 'internet'],
    tools: [
      tool('web_search', 'Search the public web for a query and return ranked results with title, URL, publication date, and a short snippet or summary.', [
        ['query', 'string', 'Natural-language or keyword search query.'],
        ['count', 'number', 'Number of results to return, between one and ten.', true],
        ['freshness', 'string', 'Optional recency window such as day, week, or month.', true],
      ]),
      tool('open_page', 'Open a web page and return its main readable text in document order. Scripts and navigation chrome are omitted and redirected URLs are reported.', [
        ['url', 'string', 'Absolute HTTP or HTTPS URL to open.'],
        ['timeout_ms', 'number', 'Maximum time to wait for the page to settle.', true],
      ]),
      tool('extract_page', 'Extract structured facts, links, or sections from an already opened page using a natural-language extraction request.', [
        ['page_id', 'string', 'Identifier returned by open_page for the loaded document.'],
        ['what', 'string', 'Description of the facts or sections to extract.'],
        ['format', 'string', 'Desired output shape such as bullets or json.', true],
      ]),
      tool('fetch_url', 'Fetch a URL directly and return response status, content type, and bounded body text. Intended for APIs and plain-text resources.', [
        ['url', 'string', 'Request URL.'],
        ['method', 'string', 'HTTP method, usually GET or HEAD.', true],
        ['headers', 'object', 'Optional request headers. Secrets are redacted from logs.', true],
      ]),
    ],
  },
  {
    id: 'deep-research',
    name: 'Deep Research',
    version: '1.6.0',
    category: 'retrieval',
    description: '多轮检索规划、交叉验证与带引用的研究简报。',
    mode: 'core',
    systemPrompt: deepResearchPrompt,
    rules: [
      'Create an explicit research plan and update it when evidence changes direction.',
      'Triangulate every material claim with at least two independent sources when available.',
      'Maintain an evidence ledger; never cite a source that was not opened and read.',
    ],
    triggers: ['research', 'web search', 'open page', 'extract page', 'source', 'citation', 'evidence', 'literature', 'brief', 'crawl', 'verify', 'search', 'extract'],
    tools: [
      tool('research_plan', 'Turn a research question into a structured plan of sub-questions, source types, search queries, and stopping criteria.', [
        ['question', 'string', 'The research question to decompose.'],
        ['depth', 'string', 'Research depth: quick, standard, or exhaustive.', true],
        ['constraints', 'array', 'Optional time, region, or source-quality constraints.', true],
      ]),
      tool('multi_search', 'Run several related search queries in parallel, deduplicate results by canonical URL, and group snippets by sub-question.', [
        ['queries', 'array', 'Search queries to execute.'],
        ['per_query', 'number', 'Maximum results to keep from each query.', true],
      ]),
      tool('crawl_site', 'Crawl a bounded set of same-site pages starting from a seed URL, extracting readable text and page metadata for later synthesis.', [
        ['seed_url', 'string', 'Starting URL for the crawl.'],
        ['max_pages', 'number', 'Maximum pages to fetch.'],
        ['path_prefix', 'string', 'Optional URL path prefix that crawled pages must share.', true],
      ]),
      tool('source_digest', 'Condense one or more source pages into claim-level notes with source ids, verbatim supporting excerpts, and publication dates.', [
        ['sources', 'array', 'Source ids or URLs to digest.'],
        ['claim_focus', 'string', 'The claim or topic each digest should address.', true],
      ]),
      tool('citation_check', 'Verify that every citation in a draft points to a consulted source and that its quoted excerpt supports the attached claim.', [
        ['draft', 'string', 'Draft text containing bracketed source markers.'],
        ['ledger_id', 'string', 'Evidence ledger to check the draft against.'],
      ]),
      tool('evidence_map', 'Build a compact map of claims, supporting and opposing sources, confidence levels, and unresolved contradictions across a research brief.', [
        ['ledger_id', 'string', 'Evidence ledger to visualize as a claim map.'],
        ['include_gaps', 'boolean', 'Include claims with insufficient evidence.', true],
      ]),
    ],
  },
  {
    id: 'browser-lens',
    name: 'Browser Lens',
    version: '2.2.0',
    category: 'vision',
    description: '以真实浏览器观察页面，截图、提取可访问性树并定位元素。',
    mode: 'core',
    systemPrompt: browserLensPrompt,
    rules: [
      'Observe the current page before every interaction and after every state-changing action.',
      'Prefer role, label, and text locators over brittle coordinates or generated selectors.',
      'Never enter passwords, recovery codes, or payment details on the user\'s behalf.',
    ],
    triggers: ['browser', 'web page', 'open page', 'page', 'screenshot', 'click', 'dom', 'accessibility', 'element', 'tab', 'visual', 'ui'],
    tools: [
      tool('open_tab', 'Open a URL in a fresh or existing browser tab and wait until the document reaches a usable loading state.', [
        ['url', 'string', 'HTTP or HTTPS URL to load.'],
        ['reuse', 'boolean', 'Reuse an existing tab on the same origin when possible.', true],
        ['wait_for', 'string', 'Optional text or selector to wait for after load.', true],
      ]),
      tool('page_snapshot', 'Return a compact accessibility tree of the active page with stable element references, roles, names, and current values.', [
        ['tab_id', 'string', 'Browser tab identifier; defaults to the active tab.', true],
        ['interactive_only', 'boolean', 'Return only focusable and clickable elements.', true],
      ]),
      tool('take_screenshot', 'Capture the visible page or a specific element as a PNG for visual inspection. Reports the viewport and any scroll clipping.', [
        ['tab_id', 'string', 'Browser tab identifier.', true],
        ['selector', 'string', 'Optional element selector to capture instead of the viewport.', true],
        ['full_page', 'boolean', 'Capture the full scrollable page when true.', true],
      ]),
      tool('click_element', 'Click a page element by snapshot reference or role and accessible name. Records the navigation or DOM change that followed.', [
        ['ref', 'string', 'Element reference returned by page_snapshot.'],
        ['button', 'string', 'Mouse button: left, right, or middle.', true],
        ['click_count', 'number', 'Number of clicks, usually one or two.', true],
      ]),
      tool('extract_dom', 'Extract structured content from the active page such as tables, lists, links, or form fields, optionally limited to a CSS selector.', [
        ['tab_id', 'string', 'Browser tab identifier.', true],
        ['selector', 'string', 'CSS selector scoping the extraction.', true],
        ['kind', 'string', 'Content kind: table, links, forms, text, or outline.', true],
      ]),
    ],
  },
  {
    id: 'mnemo-archive',
    name: 'Mnemo Archive',
    version: '0.18.1',
    category: 'memory',
    description: '跨会话长期记忆：写入、检索、更新与整理知识片段。',
    mode: 'core',
    systemPrompt: mnemoPrompt,
    rules: [
      'Search before saving; update an existing memory when it already covers the fact.',
      'Write self-contained memories with enough context to remain meaningful months later.',
      'Return memory ids in recall results and say plainly when nothing relevant exists.',
    ],
    triggers: ['memory', 'remember', 'recall', 'knowledge', 'archive', 'save', 'store', 'long-term', 'context'],
    tools: [
      tool('memory_save', 'Save one durable, self-contained memory for future sessions. Rejects duplicates when an existing memory already captures the same fact.', [
        ['content', 'string', 'The durable fact, preference, or decision to remember.'],
        ['tags', 'array', 'Short retrieval tags for the memory.', true],
        ['importance', 'number', 'Durability weight from one to five.', true],
      ]),
      tool('memory_search', 'Search remembered knowledge by meaning and keywords, returning ranked memory snippets with ids, dates, and relevance scores.', [
        ['query', 'string', 'What to recall from long-term memory.'],
        ['limit', 'number', 'Maximum number of memories to return.', true],
        ['type', 'string', 'Optional memory type filter such as preference or decision.', true],
      ]),
      tool('memory_get', 'Read the complete text and metadata of one remembered knowledge item by its exact memory id.', [
        ['id', 'string', 'Unique identifier returned by memory_search or memory_list.'],
      ]),
      tool('memory_list', 'List stored memories by type, workspace scope, or recency. Returns ids and routing summaries without dumping full contents.', [
        ['type', 'string', 'Filter by memory type.', true],
        ['limit', 'number', 'Maximum rows to list.', true],
        ['offset', 'number', 'Pagination offset.', true],
      ]),
      tool('memory_update', 'Revise the text, tags, or importance of an existing memory while keeping its identity and history traceable.', [
        ['id', 'string', 'Memory id to revise.'],
        ['content', 'string', 'Replacement memory text.', true],
        ['importance', 'number', 'New importance from one to five.', true],
      ]),
      tool('memory_forget', 'Suppress a memory from automatic recall and search without permanently deleting its stored record. Can be restored later.', [
        ['id', 'string', 'Memory id to suppress or restore.'],
        ['forgotten', 'boolean', 'True to suppress, false to restore visibility.', true],
      ]),
    ],
  },
  {
    id: 'notebook-memory',
    name: 'Notebook Memory',
    version: '0.9.4',
    category: 'memory',
    description: '本地笔记式记忆：记录、回忆、归档和关联个人知识。',
    mode: 'core',
    systemPrompt: notebookPrompt,
    rules: [
      'Capture only durable knowledge, decisions, and user-authored facts as notes.',
      'Recall by meaning as well as wording, and include the note title and date in every result.',
      'Prefer archiving over deleting old notes, and link related notes when the connection is durable.',
    ],
    triggers: ['memory', 'remember', 'recall', 'knowledge', 'archive', 'note', 'store', 'journal', 'long-term', 'personal'],
    tools: [
      tool('note_remember', 'Store a durable notebook entry with a title, body, and optional labels so it can be recalled in later sessions.', [
        ['title', 'string', 'Short descriptive title for the note.'],
        ['body', 'string', 'The knowledge, decision, or observation to remember.'],
        ['labels', 'array', 'Optional labels for grouping related notes.', true],
      ]),
      tool('note_recall', 'Recall saved notes by meaning or keywords, returning the note body with its title, labels, and creation date.', [
        ['query', 'string', 'Topic or phrase to recall from saved notes.'],
        ['limit', 'number', 'Maximum notes to return.', true],
        ['labels', 'array', 'Restrict recall to notes carrying all of these labels.', true],
      ]),
      tool('note_archive', 'Move an old note out of active recall while keeping it searchable in the archive. The note can be restored at any time.', [
        ['note_id', 'string', 'Identifier of the note to archive or restore.'],
        ['restore', 'boolean', 'Restore the note to active memory instead of archiving it.', true],
      ]),
      tool('note_link', 'Create a typed link between two saved notes so related knowledge surfaces together during later recall.', [
        ['from_id', 'string', 'Source note identifier.'],
        ['to_id', 'string', 'Target note identifier.'],
        ['relation', 'string', 'Short relation label such as supports or depends_on.'],
      ]),
    ],
  },
  {
    id: 'mcp-bridge',
    name: 'MCP Bridge',
    version: '1.4.3',
    category: 'mcp',
    description: '连接外部 MCP 服务，将远端工具映射为本地能力。',
    mode: 'core',
    systemPrompt: mcpPrompt,
    rules: [
      'Inspect a server\'s advertised schema before invoking any remote tool.',
      'Never retry a mutating remote call unless the server documents that it is idempotent.',
      'Surface transport and authorization failures by server name instead of falling back to a different integration.',
    ],
    triggers: ['mcp', 'server', 'resource', 'remote', 'connector', 'integration', 'tool', 'external'],
    tools: [
      tool('mcp_list_servers', 'List configured MCP servers with connection status, protocol version, and a short capability summary for each server.', [
        ['include_disabled', 'boolean', 'Include configured servers that are currently switched off.', true],
      ]),
      tool('mcp_call_tool', 'Invoke a named tool exposed by a connected MCP server with arguments validated against the server-advertised JSON schema.', [
        ['server', 'string', 'Configured MCP server name.'],
        ['tool', 'string', 'Remote tool name as advertised by the server.'],
        ['arguments', 'object', 'Arguments passed to the remote tool.'],
      ]),
      tool('mcp_read_resource', 'Read a resource exposed by an MCP server by URI and return its MIME type and bounded content for inspection.', [
        ['server', 'string', 'Configured MCP server name.'],
        ['uri', 'string', 'Resource URI advertised by the server.'],
      ]),
      tool('mcp_refresh', 'Reconnect one or all MCP servers, refresh their advertised tools and resources, and report any capability changes.', [
        ['server', 'string', 'Server to refresh; omit to refresh all configured servers.', true],
      ]),
    ],
  },
  {
    id: 'task-orchestrator',
    name: 'Task Orchestrator',
    version: '2.0.1',
    category: 'utility',
    description: '把复杂目标拆解为可追踪的计划、任务与里程碑。',
    mode: 'core',
    systemPrompt: taskPrompt,
    rules: [
      'Create a plan with observable acceptance criteria before starting multi-step work.',
      'Keep tasks owner-scoped and avoid duplicating work already represented in the plan.',
      'Close a task only when its acceptance criteria are verified, not merely attempted.',
    ],
    triggers: ['task', 'plan', 'workflow', 'milestone', 'agent', 'schedule', 'background', 'track'],
    tools: [
      tool('task_plan', 'Create or replace a structured plan for a goal, with milestones, dependencies, acceptance criteria, and an explicit scope boundary.', [
        ['goal', 'string', 'Outcome the plan should achieve.'],
        ['milestones', 'array', 'Ordered milestone descriptions.'],
        ['constraints', 'array', 'Optional time, budget, or ownership constraints.', true],
      ]),
      tool('task_spawn', 'Create a new task in the plan and optionally assign it to a role or teammate. Dependencies must reference existing task ids.', [
        ['title', 'string', 'Short imperative task title.'],
        ['description', 'string', 'Detailed instructions and acceptance criteria.'],
        ['depends_on', 'array', 'Task ids that must finish before this task becomes ready.', true],
      ]),
      tool('task_list', 'List plan tasks with status, owner, dependencies, and latest attempt so progress can be reviewed at a glance.', [
        ['status', 'string', 'Filter by pending, running, completed, or failed.', true],
        ['owner', 'string', 'Filter by task owner.', true],
      ]),
      tool('task_complete', 'Mark a task complete or failed with an evidence note describing what was verified, what changed, and any remaining risk.', [
        ['task_id', 'string', 'Task identifier.'],
        ['status', 'string', 'Outcome: completed or failed.'],
        ['evidence', 'string', 'Verification evidence supporting the outcome.'],
      ]),
    ],
  },
  {
    id: 'terminal-pilot',
    name: 'Terminal Pilot',
    version: '1.2.0',
    category: 'code',
    description: '持久终端会话：运行命令、读取屏幕与中断进程。',
    mode: 'core',
    systemPrompt: terminalPrompt,
    rules: [
      'Inspect the current terminal screen before typing so you do not replay uncertain input.',
      'Prefer bounded non-interactive commands and read to a prompt before starting the next step.',
      'Never type passwords, tokens, or one-time codes; ask the user to enter them directly.',
    ],
    triggers: ['terminal', 'shell', 'command', 'process', 'pty', 'bash', 'console', 'session'],
    tools: [
      tool('terminal_open', 'Create or reuse a persistent shell session with a chosen working directory and report its session id and initial prompt.', [
        ['cwd', 'string', 'Working directory for the new shell session.', true],
        ['shell', 'string', 'Optional shell executable override.', true],
      ]),
      tool('terminal_send', 'Send text or a command to a persistent terminal session either with Enter submitted or as raw unsubmitted input.', [
        ['session_id', 'string', 'Terminal session identifier.'],
        ['text', 'string', 'Exactly the text to send to the terminal.'],
        ['submit', 'boolean', 'Press Enter after sending the text.', true],
      ]),
      tool('terminal_read', 'Read the rendered screen or recent output of a persistent terminal session without sending any input.', [
        ['session_id', 'string', 'Terminal session identifier.'],
        ['lines', 'number', 'Number of most recent lines to return.', true],
      ]),
    ],
  },
  {
    id: 'prompt-lab',
    name: 'Prompt Lab',
    version: '0.7.2',
    category: 'utility',
    description: '面向提示词工程的规范库与模板实验台，内置大量写作准则。',
    mode: 'core',
    systemPrompt: promptLabPrompt,
    rules: [
      'Edit only the section the user names and summarize the scope of the change afterwards.',
      'Define the evaluation rubric before inspecting variant outputs, and report per-case results.',
      'Never present an unrun evaluation or invented benchmark number as evidence.',
    ],
    triggers: ['prompt', 'instruction', 'rubric', 'evaluate', 'review', 'template', 'writing', 'guideline'],
    tools: [
      tool('prompt_lint', 'Review a prompt against clarity, conflicts, testability, and scope discipline, returning prioritised findings with quoted evidence.', [
        ['prompt', 'string', 'Prompt text to review.'],
        ['intent', 'string', 'What the prompt is supposed to achieve.', true],
        ['strict', 'boolean', 'Include lower-severity style suggestions when true.', true],
      ]),
      tool('prompt_compare', 'Compare two prompt variants against a shared rubric and set of test cases, reporting per-case outcomes and a recommendation.', [
        ['variant_a', 'string', 'Baseline prompt text.'],
        ['variant_b', 'string', 'Candidate prompt text.'],
        ['test_cases', 'array', 'Representative inputs used to compare the variants.'],
      ]),
    ],
  },
  {
    id: 'office-kit',
    name: 'Office Kit',
    version: '1.8.0',
    category: 'utility',
    description: '文档渲染、格式转换与电子表格重算，按需加载以节省常驻上下文。',
    mode: 'ondemand',
    systemPrompt: officePrompt,
    rules: [
      'Preserve formulas, styles, and sheet names unless the task explicitly changes them.',
      'Inspect the output for fidelity after every conversion or recalculation.',
    ],
    triggers: ['document', 'office', 'spreadsheet', 'render', 'convert', 'docx', 'xlsx', 'pdf', 'formula'],
    tools: [
      tool('render_document', 'Render a DOCX, PPTX, or spreadsheet into a visual preview while preserving layout, fonts, and page structure for inspection.', [
        ['path', 'string', 'Path of the office document to render.'],
        ['pages', 'string', 'Optional page or slide range such as 1-4.', true],
        ['dpi', 'number', 'Rasterization density for the preview.', true],
      ]),
      tool('convert_document', 'Convert a document between supported formats such as DOCX, PDF, or Markdown, preserving headings, tables, and embedded images.', [
        ['source', 'string', 'Path of the source document.'],
        ['target_format', 'string', 'Output format such as pdf, docx, or markdown.'],
        ['output', 'string', 'Optional destination path for the converted file.', true],
      ]),
      tool('recalc_spreadsheet', 'Recalculate formulas in an Excel workbook and report cells whose values changed, including any formula errors introduced.', [
        ['path', 'string', 'Path of the workbook to recalculate.'],
        ['sheet', 'string', 'Optional sheet name to limit recalculation.', true],
      ]),
      tool('read_spreadsheet', 'Read a bounded range from a spreadsheet as typed rows with headers, formulas, cached values, and hidden-column metadata.', [
        ['path', 'string', 'Workbook path.'],
        ['range', 'string', 'A1-style range to read, such as Sheet1!A1:H40.'],
        ['include_formulas', 'boolean', 'Return formulas alongside cached values.', true],
      ]),
    ],
  },
  {
    id: 'doc-reader',
    name: 'Doc Reader',
    version: '1.3.5',
    category: 'retrieval',
    description: '解析长文 PDF、Markdown 与网页为结构化阅读卡片，按需加载。',
    mode: 'ondemand',
    systemPrompt: docReaderPrompt,
    rules: [
      'Build a document outline before summarising and keep section references intact.',
      'If a page cannot be parsed, identify that page explicitly rather than filling gaps with plausible text.',
    ],
    triggers: ['document', 'pdf', 'markdown', 'outline', 'summarize', 'extract', 'read', 'page', 'section'],
    tools: [
      tool('read_pdf', 'Extract text, tables, and page metadata from a PDF document, preserving reading order and flagging unreadable pages.', [
        ['path', 'string', 'Path or URL of the PDF document.'],
        ['pages', 'string', 'Optional page range such as 1-12.', true],
        ['ocr', 'boolean', 'Run OCR for scanned pages when text extraction is empty.', true],
      ]),
      tool('outline_document', 'Build a hierarchical outline of headings, sections, and page or slide anchors for a long document before summarization.', [
        ['path', 'string', 'Path or URL of the document.'],
        ['depth', 'number', 'Maximum outline depth to include.', true],
      ]),
      tool('summarize_chunks', 'Summarize selected document sections into compact, source-anchored reading cards that preserve key figures and caveats.', [
        ['path', 'string', 'Path or URL of the document.'],
        ['sections', 'array', 'Section identifiers or heading titles to summarize.'],
        ['max_words', 'number', 'Approximate length budget per summary card.', true],
      ]),
    ],
  },
  {
    id: 'design-review',
    name: 'Design Review',
    version: '0.6.1',
    category: 'vision',
    description: '对界面截图进行版式、层级与可访问性审校。',
    mode: 'dormant',
    systemPrompt: designReviewPrompt,
    rules: [
      'Name the single highest-leverage visual fix first, with concrete evidence from the screenshot.',
      'Respect the existing product design system and avoid trend-driven changes that hurt usability.',
    ],
    triggers: ['design', 'layout', 'visual', 'contrast', 'accessibility', 'screenshot', 'interface', 'typography', 'review'],
    tools: [
      tool('review_layout', 'Review an interface screenshot for hierarchy, spacing rhythm, alignment, and action clarity, returning prioritised visual findings.', [
        ['image', 'string', 'Screenshot attachment path or reference.'],
        ['context', 'string', 'Product context and intended user action.', true],
      ]),
      tool('check_contrast', 'Measure text and background contrast ratios for the selected interface region and flag pairs that fail WCAG AA thresholds.', [
        ['image', 'string', 'Screenshot to inspect.'],
        ['region', 'string', 'Optional bounding box or named region to measure.', true],
      ]),
      tool('audit_accessibility', 'Audit a screen for keyboard focus visibility, touch-target size, semantic hierarchy, and screen-reader labelling risks.', [
        ['image', 'string', 'Screenshot to audit.'],
        ['platform', 'string', 'Target platform: web, desktop, or mobile.', true],
      ]),
    ],
  },
  {
    id: 'image-forge',
    name: 'Image Forge',
    version: '1.0.2',
    category: 'vision',
    description: '生成与变体编辑图像，输出可直接预览的视觉素材。',
    mode: 'dormant',
    systemPrompt: imageForgePrompt,
    rules: [
      'Define composition, palette, and lighting before generating an image.',
      'Never claim an output is licensed for a use you cannot verify.',
    ],
    triggers: ['image', 'design', 'visual', 'generate', 'compose', 'asset', 'illustration', 'edit'],
    tools: [
      tool('generate_image', 'Generate an image from a detailed visual brief with explicit composition, palette, lighting, and aspect-ratio controls.', [
        ['prompt', 'string', 'Visual brief describing subject, style, and composition.'],
        ['aspect_ratio', 'string', 'Output aspect ratio such as 16:9 or 1:1.', true],
        ['transparent', 'boolean', 'Request a transparent background when the format supports it.', true],
      ]),
      tool('edit_image', 'Edit or vary an existing image using a targeted instruction and an optional mask, preserving everything outside the masked region.', [
        ['image', 'string', 'Path to the source image.'],
        ['instruction', 'string', 'Targeted visual change to apply.'],
        ['mask', 'string', 'Optional mask identifying the editable region.', true],
      ]),
    ],
  },
  {
    id: 'release-notes',
    name: 'Release Notes',
    version: '0.4.0',
    category: 'code',
    description: '从提交记录生成结构清晰、面向用户的版本说明。',
    mode: 'dormant',
    systemPrompt: releaseNotesPrompt,
    rules: [
      'Group changes by user impact and put breaking changes and migrations first.',
      'Never invent a feature or omit a breaking change from the summary.',
    ],
    triggers: ['release', 'changelog', 'version', 'commit', 'notes', 'migration', 'history', 'tag'],
    tools: [
      tool('draft_release_notes', 'Draft release notes for a version range from commit history, grouping entries by user impact and highlighting breaking changes.', [
        ['from_ref', 'string', 'Git ref where the release range begins.'],
        ['to_ref', 'string', 'Git ref where the release range ends.'],
        ['audience', 'string', 'Target audience: user, developer, or operator.', true],
      ]),
      tool('categorize_commits', 'Classify raw commits into features, fixes, performance, documentation, and maintenance, dropping noise commits.', [
        ['commits', 'array', 'Raw commit subjects or hashes to classify.'],
        ['drop_noise', 'boolean', 'Omit internal chore and merge commits.', true],
      ]),
    ],
  },
];

/** Build complete plugin nodes from mock seeds, with consistent token accounting. */
export function buildMockPlugins(): PluginNode[] {
  return MOCK_PLUGIN_SEEDS.map((seed) => {
    const tools = seed.tools.map((toolSeed) => toolSpecFromSeed(toolSeed));
    const onDemandTokens = estimateOnDemandStub({ name: seed.name, description: seed.description, tools });
    const base: PluginNode = {
      id: seed.id,
      name: seed.name,
      version: seed.version,
      category: seed.category,
      description: seed.description,
      enabled: seed.mode !== 'dormant',
      mode: seed.mode,
      tools,
      triggers: seed.triggers,
      tokenParts: { system: 0, tools: 0, rules: 0, total: 0 },
      totalTokens: 0,
      injectedTokens: 0,
      onDemandTokens,
      systemPrompt: seed.systemPrompt,
      rules: seed.rules,
      intercepts: seed.intercepts ?? [],
      incompatibleWith: seed.incompatibleWith ?? [],
      source: 'mock',
      attribution: 'exact',
    };
    return hydratePluginTokens(base);
  });
}
