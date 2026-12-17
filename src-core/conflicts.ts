import type { ConflictEdge, HardFinding, PluginNode } from './types';

const STOPWORDS = new Set([
  'the', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'with', 'from', 'by', 'as', 'is', 'are', 'be', 'been', 'being',
  'this', 'that', 'these', 'those', 'it', 'its', 'their', 'our', 'your', 'my', 'we', 'you', 'they', 'them', 'us',
  'not', 'no', 'do', 'does', 'did', 'can', 'could', 'should', 'would', 'will', 'shall', 'may', 'might', 'must',
  'have', 'has', 'had', 'when', 'where', 'which', 'who', 'what', 'why', 'how', 'than', 'then', 'so', 'such', 'if',
  'else', 'also', 'into', 'onto', 'over', 'under', 'about', 'after', 'before', 'between', 'through', 'during',
  'within', 'without', 'per', 'via', 'each', 'any', 'all', 'some', 'more', 'most', 'other', 'another', 'one', 'two',
  'three', 'first', 'last', 'new', 'existing', 'current', 'only', 'used', 'use', 'using', 'return', 'returns',
  'returned', 'result', 'results', 'value', 'values', 'text', 'string', 'number', 'boolean', 'object', 'array',
  'item', 'items', 'list', 'true', 'false', 'default', 'defaults', 'optional', 'required', 'provided', 'provide',
  'allow', 'allows', 'while', 'make', 'makes', 'made', 'get', 'gets', 'set', 'sets', 'find', 'finds', 'keep', 'keeps',
  'check', 'checks', 'some', 'every', 'etc', 'one', 'two', 'out', 'up', 'down', 'own', 'same', 'both', 'either',
  'neither', 'more', 'less', 'least', 'above', 'below', 'again', 'further', 'once', 'here', 'there', 'very', 'just',
]);

const GENERIC_EVIDENCE = new Set([
  'file', 'files', 'path', 'paths', 'workspace', 'workspace-relative', 'optional', 'currently', 'exact', 'given',
  'returns', 'return', 'including', 'based', 'specified', 'selected', 'available', 'requested', 'natural-language',
]);

export interface PluginVector {
  id: string;
  weights: Map<string, number>;
  norm: number;
  topTerms: Set<string>;
  triggerTokens: Set<string>;
}

/** Split identifiers and natural-language text into comparable lowercase terms. */
export function tokenize(input: string, options: { keepStopwords?: boolean } = {}): string[] {
  const expanded = input
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Za-z])([0-9])/g, '$1 $2')
    .toLowerCase();
  const out: string[] = [];
  const re = /[a-z][a-z0-9_]{1,}|[\u4e00-\u9fff]+/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(expanded))) {
    const chunk = match[0];
    if (/^[\u4e00-\u9fff]+$/.test(chunk)) {
      if (chunk.length === 1) out.push(chunk);
      else for (let i = 0; i < chunk.length - 1; i += 1) out.push(chunk.slice(i, i + 2));
      continue;
    }
    for (const raw of chunk.split('_')) {
      if (raw.length < 2) continue;
      if (!options.keepStopwords && STOPWORDS.has(raw)) continue;
      out.push(raw);
    }
  }
  return out;
}

function addWeighted(map: Map<string, number>, tokens: string[], weight: number): void {
  for (const token of tokens) {
    if (token.length < 2) continue;
    map.set(token, (map.get(token) ?? 0) + weight);
  }
}

/** Build one weighted term-frequency document per active plugin. */
export function buildPluginDocuments(plugins: PluginNode[]): Map<string, Map<string, number>> {
  const docs = new Map<string, Map<string, number>>();
  for (const plugin of plugins) {
    if (plugin.mode === 'dormant') continue;
    const counts = new Map<string, number>();
    for (const tool of plugin.tools) {
      if (!tool.enabled) continue;
      addWeighted(counts, tokenize(tool.name), 3.2);
      addWeighted(counts, tokenize(tool.description), 1);
      for (const param of Object.keys((tool.parameters.properties as Record<string, unknown> | undefined) ?? {})) {
        addWeighted(counts, tokenize(param), 1.8);
      }
    }
    for (const trigger of plugin.triggers) {
      // Curated trigger phrases are the strongest signal of intended overlap:
      // two plugins may describe the same job with very different tool prose.
      addWeighted(counts, tokenize(trigger), 9);
    }
    docs.set(plugin.id, counts);
  }
  return docs;
}

export function buildVectors(plugins: PluginNode[]): Map<string, PluginVector> {
  const docs = buildPluginDocuments(plugins);
  const n = Math.max(1, docs.size);
  const df = new Map<string, number>();
  for (const counts of docs.values()) {
    for (const term of counts.keys()) df.set(term, (df.get(term) ?? 0) + 1);
  }
  const vectors = new Map<string, PluginVector>();
  for (const plugin of plugins) {
    const counts = docs.get(plugin.id);
    if (!counts) continue;
    let total = 0;
    for (const value of counts.values()) total += value;
    const weights = new Map<string, number>();
    let sumSquares = 0;
    if (total > 0) {
      for (const [term, count] of counts) {
        const tf = count / total;
        const idf = Math.log((n + 1) / ((df.get(term) ?? 0) + 1)) + 1;
        const weight = tf * idf;
        weights.set(term, weight);
        sumSquares += weight * weight;
      }
    }
    const sorted = [...weights.entries()].sort((a, b) => b[1] - a[1]);
    const triggerTokens = new Set<string>();
    for (const trigger of plugin.triggers) for (const token of tokenize(trigger)) triggerTokens.add(token);
    vectors.set(plugin.id, {
      id: plugin.id,
      weights,
      norm: Math.sqrt(sumSquares) || 1,
      topTerms: new Set(sorted.slice(0, 24).map(([term]) => term)),
      triggerTokens,
    });
  }
  return vectors;
}

export interface SimilarityResult {
  cosine: number;
  jaccard: number;
  score: number;
  keywords: string[];
}

export function computeSimilarity(a: PluginVector, b: PluginVector): SimilarityResult {
  let dot = 0;
  let sharedWeightSum = 0;
  for (const [term, weight] of a.weights) {
    const other = b.weights.get(term);
    if (other === undefined) continue;
    dot += weight * other;
    sharedWeightSum += Math.min(weight, other);
  }
  const cosine = dot / (a.norm * b.norm);
  let intersection = 0;
  let union = 0;
  for (const term of a.topTerms) {
    const inB = b.topTerms.has(term);
    if (inB) intersection += 1;
    union += 1;
  }
  for (const term of b.topTerms) if (!a.topTerms.has(term)) union += 1;
  const jaccard = union === 0 ? 0 : intersection / union;
  // Calibrated to read as an overlap percentage for human curators: cosine
  // carries the bulk of the signal, with top-term Jaccard guarding against
  // long-tail vocabulary dilution. The final score stays clamped to 0..1.
  const combined = 0.8 * cosine + 0.2 * jaccard;
  const candidates: Array<{ term: string; weight: number; trigger: boolean }> = [];
  for (const [term, weight] of a.weights) {
    const other = b.weights.get(term);
    if (other === undefined) continue;
    if (term.length < 3 && !/^[\u4e00-\u9fff]{2}$/.test(term)) continue;
    if (GENERIC_EVIDENCE.has(term)) continue;
    if (/^\d+$/.test(term)) continue;
    candidates.push({
      term,
      weight: Math.min(weight, other),
      trigger: a.triggerTokens.has(term) && b.triggerTokens.has(term),
    });
  }
  candidates.sort((x, y) => (Number(y.trigger) - Number(x.trigger)) || (y.weight - x.weight));
  const keywords = candidates.slice(0, 5).map((entry) => entry.term);
  return { cosine, jaccard, score: Math.max(0, Math.min(1, combined * 1.25)), keywords };
}

const SOFT_THRESHOLD = 0.34;

function pairHardFindings(a: PluginNode, b: PluginNode): HardFinding[] {
  const findings: HardFinding[] = [];
  const toolsA = new Map(a.tools.filter((tool) => tool.enabled).map((tool) => [tool.name, tool]));
  const toolsB = new Map(b.tools.filter((tool) => tool.enabled).map((tool) => [tool.name, tool]));
  for (const name of toolsA.keys()) {
    if (toolsB.has(name)) findings.push({ type: 'tool-name', detail: `同名工具 ${name}` });
  }
  const interceptsB = new Set(b.intercepts.map((value) => value.toLowerCase()));
  for (const intercept of a.intercepts) {
    if (interceptsB.has(intercept.toLowerCase())) findings.push({ type: 'intercept', detail: `重复拦截命令 ${intercept}` });
  }
  if (a.incompatibleWith.includes(b.id) || b.incompatibleWith.includes(a.id)) {
    findings.push({ type: 'incompatible', detail: '显式声明不兼容' });
  }
  return findings;
}

/** Detect hard collisions and semantic overlaps among active (mounted) plugins. */
export function analyzeConflicts(plugins: PluginNode[]): ConflictEdge[] {
  // Conflicts describe contention for the always-injected context. Deferred
  // (on-demand) and parked plugins are not competing until they are activated.
  const active = plugins.filter((plugin) => plugin.mode === 'core');
  const activeById = new Map(active.map((plugin) => [plugin.id, plugin]));
  const vectors = buildVectors(active);
  const edges: ConflictEdge[] = [];
  for (let i = 0; i < active.length; i += 1) {
    for (let j = i + 1; j < active.length; j += 1) {
      const a = active[i];
      const b = active[j];
      const va = vectors.get(a.id);
      const vb = vectors.get(b.id);
      if (!va || !vb) continue;
      const sim = computeSimilarity(va, vb);
      const hardFindings = pairHardFindings(a, b);
      if (hardFindings.length > 0) {
        const score = Math.min(99, Math.max(84, Math.round(sim.score * 100)));
        edges.push({
          id: `${a.id}--${b.id}`,
          a: a.id,
          b: b.id,
          kind: 'hard',
          score,
          reasons: hardFindings.map((finding) => finding.detail),
          keywords: sim.keywords,
          hardFindings,
        });
      } else if (sim.score >= SOFT_THRESHOLD) {
        edges.push({
          id: `${a.id}--${b.id}`,
          a: a.id,
          b: b.id,
          kind: 'soft',
          score: Math.round(sim.score * 100),
          reasons: [`工具语义与触发词重叠 ${Math.round(sim.score * 100)}%`],
          keywords: sim.keywords,
        });
      }
    }
  }
  // Keep the active map referenced for future evidence enrichment.
  void activeById;
  return edges.sort((x, y) => (x.kind === y.kind ? y.score - x.score : x.kind === 'hard' ? -1 : 1));
}

/** Measure overlap between two arbitrary text blobs with the same vector recipe (exported for tests). */
export function similarityFromTexts(aText: string, bText: string): number {
  const make = (text: string) => {
    const counts = new Map<string, number>();
    for (const token of tokenize(text)) counts.set(token, (counts.get(token) ?? 0) + 1);
    return counts;
  };
  const a = make(aText);
  const b = make(bText);
  const all = [...new Set([...a.keys(), ...b.keys()])];
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (const token of all) {
    const df = (a.has(token) ? 1 : 0) + (b.has(token) ? 1 : 0);
    const idf = Math.log(3 / (df + 1)) + 1;
    const wa = (a.get(token) ?? 0) * idf;
    const wb = (b.get(token) ?? 0) * idf;
    dot += wa * wb;
    na += wa * wa;
    nb += wb * wb;
  }
  return dot / (Math.sqrt(na || 1) * Math.sqrt(nb || 1));
}
