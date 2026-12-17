import { useEffect, useMemo, useRef, useState } from 'react';
import type * as React from 'react';
import { MagnifyingGlass, X } from '@phosphor-icons/react';
import { CATEGORY_META, MODE_META, type GravityState, type PluginNode } from '../../src-core/types';
import { formatInt } from '../lib/format';

interface CommandPaletteProps {
  state: GravityState;
  onClose: () => void;
  onPick: (pluginId: string, toolName?: string) => void;
}

interface PaletteItem {
  key: string;
  kind: 'plugin' | 'tool';
  plugin: PluginNode;
  toolName?: string;
  title: string;
  subtitle: string;
  meta: string;
}

export function CommandPalette({ state, onClose, onPick }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => window.clearTimeout(timer);
  }, []);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    const allPlugins = [...state.plugins];
    const pluginItems = allPlugins
      .filter((plugin) => q.length === 0
        || plugin.name.toLowerCase().includes(q)
        || plugin.description.toLowerCase().includes(q)
        || CATEGORY_META[plugin.category].label.includes(query.trim())
        || plugin.tools.some((tool) => tool.enabled && (tool.name.toLowerCase().includes(q) || tool.description.toLowerCase().includes(q))))
      .sort((a, b) => b.injectedTokens - a.injectedTokens);
    const toolItems: PaletteItem[] = [];
    for (const plugin of allPlugins) {
      for (const tool of plugin.tools) {
        if (q.length > 0 && (tool.name.toLowerCase().includes(q) || tool.description.toLowerCase().includes(q))) {
          toolItems.push({
            key: `tool:${plugin.id}:${tool.name}`,
            kind: 'tool',
            plugin,
            toolName: tool.name,
            title: tool.name,
            subtitle: tool.description,
            meta: plugin.name,
          });
        }
      }
    }
    toolItems.sort((a, b) => a.title.localeCompare(b.title));
    const byQueryName = (a: PluginNode, b: PluginNode) => {
      if (!q) return 0;
      const aStarts = a.name.toLowerCase().startsWith(q) ? 0 : 1;
      const bStarts = b.name.toLowerCase().startsWith(q) ? 0 : 1;
      return aStarts - bStarts;
    };
    const sortedPlugins = q ? [...pluginItems].sort((a, b) => byQueryName(a, b) || b.injectedTokens - a.injectedTokens) : pluginItems.slice(0, 9);
    const results: PaletteItem[] = sortedPlugins.map((plugin) => ({
      key: `plugin:${plugin.id}`,
      kind: 'plugin',
      plugin,
      title: plugin.name,
      subtitle: plugin.description,
      meta: CATEGORY_META[plugin.category].label,
    }));
    if (q.length > 0) {
      results.push(...toolItems.slice(0, 14));
    } else {
      // A few featured tools help the shortcut feel useful even before typing.
      const featured = toolItems.slice(0, 0);
      results.push(...featured);
    }
    return results;
  }, [query, state.plugins]);

  useEffect(() => { setActiveIndex(0); }, [query]);

  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    node?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  const pluginCount = items.filter((item) => item.kind === 'plugin').length;

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') { event.preventDefault(); onClose(); return; }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (items.length === 0) return;
      setActiveIndex((index) => (index + 1) % items.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (items.length === 0) return;
      setActiveIndex((index) => (index - 1 + items.length) % items.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const item = items[activeIndex];
      if (item) onPick(item.plugin.id, item.toolName);
    }
  };

  return (
    <div className="palette-backdrop" data-hud-interactive="true" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="palette glass-panel" role="dialog" aria-modal="true" aria-label="搜索插件或工具" onKeyDown={handleKeyDown}>
        <div className="palette-input-row">
          <MagnifyingGlass size={17} weight="regular" />
          <input
            ref={inputRef}
            className="palette-input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索插件、工具或能力关键词…"
            aria-label="搜索插件或工具"
            spellCheck={false}
            autoComplete="off"
          />
          {query.length > 0 ? (
            <button type="button" className="palette-clear" onClick={() => { setQuery(''); inputRef.current?.focus(); }} aria-label="清空搜索"><X size={11} weight="bold" /></button>
          ) : (
            <kbd className="palette-kbd">ESC</kbd>
          )}
        </div>

        <div className="palette-results" ref={listRef} role="listbox" aria-label="搜索结果">
          {items.length === 0 && (
            <div className="palette-empty">
              <span>没有找到匹配「{query.trim()}」的行星或工具。</span>
              <small>试试工具名，例如 apply_patch、web_search、memory_search。</small>
            </div>
          )}
          {items.map((item, index) => (
            <div key={item.key}>
              {item.kind === 'plugin' && index === 0 && (
                <div className="palette-group-label"><span>行星 · 插件</span><em>{qCount(pluginCount)}</em></div>
              )}
              {item.kind === 'tool' && index === pluginCount && (
                <div className="palette-group-label"><span>卫星 · 工具</span><em>{items.length - pluginCount}</em></div>
              )}
              <button
                type="button" role="option" aria-selected={index === activeIndex} data-index={index}
                className={`palette-item ${index === activeIndex ? 'is-active' : ''}`}
                onPointerEnter={() => setActiveIndex(index)}
                onClick={() => onPick(item.plugin.id, item.toolName)}
              >
                {item.kind === 'plugin' ? (
                  <span className="palette-planet-dot" style={{ background: CATEGORY_META[item.plugin.category].color, boxShadow: `0 0 10px ${CATEGORY_META[item.plugin.category].color}55` }} />
                ) : (
                  <span className="palette-moon-dot" style={{ background: CATEGORY_META[item.plugin.category].color }} />
                )}
                <span className="palette-item-copy">
                  <span className={`palette-title ${item.kind === 'tool' ? 'mono' : ''}`}>
                    {item.kind === 'tool' ? item.title : item.plugin.name}
                    {item.kind === 'plugin' && <em>v{item.plugin.version}</em>}
                  </span>
                  <span className="palette-subtitle">
                    {item.kind === 'plugin' ? item.subtitle : `${item.meta} · ${item.subtitle}`}
                  </span>
                </span>
                <span className="palette-item-side">
                  <span className="palette-meta">{item.kind === 'plugin' ? item.meta : MODE_META[item.plugin.mode].short}</span>
                  {item.kind === 'plugin' && <span className="palette-tokens mono">~{formatInt(item.plugin.injectedTokens)}</span>}
                </span>
              </button>
            </div>
          ))}
        </div>
        <div className="palette-footer">
          <span><kbd>↑</kbd><kbd>↓</kbd> 选择</span>
          <span><kbd>Enter</kbd> 飞向并聚焦</span>
          <span><kbd>Esc</kbd> 关闭</span>
        </div>
      </div>
    </div>
  );
}

function qCount(count: number): string {
  return `${count} 项`;
}
