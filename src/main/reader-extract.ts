/**
 * Builds the script that finds a page's main article with Mozilla Readability (Apache-2.0) and
 * returns it as a plain tree of allowed elements. It runs in an isolated world on a copy of
 * the document the user already has open, so it sees only what the page shows them: it loads
 * nothing, follows no links and does not get around paywalls or other limits.
 */
import readabilitySource from '@mozilla/readability/Readability.js?raw';
import readerableSource from '@mozilla/readability/Readability-readerable.js?raw';

const WALKER = `
  const MAP = { P:'p',H1:'h1',H2:'h2',H3:'h3',H4:'h4',H5:'h5',H6:'h6',UL:'ul',OL:'ol',LI:'li',BLOCKQUOTE:'blockquote',
    PRE:'pre',CODE:'code',KBD:'code',SAMP:'code',EM:'em',I:'em',STRONG:'strong',B:'strong',A:'a',IMG:'img',FIGURE:'figure',
    FIGCAPTION:'figcaption',BR:'br',HR:'hr',TABLE:'table',THEAD:'thead',TBODY:'tbody',TR:'tr',TH:'th',TD:'td',SUP:'sup',SUB:'sub',
    DL:'dl',DT:'dt',DD:'dd' };
  const SKIP = new Set(['SCRIPT','STYLE','NOSCRIPT','TEMPLATE','IFRAME','OBJECT','EMBED','SVG','CANVAS','FORM','INPUT','BUTTON','SELECT','TEXTAREA','VIDEO','AUDIO']);
  let budget = 30000;
  const walk = (node, depth) => {
    if (budget-- <= 0) return [];
    if (node.nodeType === 3) return node.nodeValue ? [node.nodeValue] : [];
    if (node.nodeType !== 1 || SKIP.has(node.tagName)) return [];
    const kids = [];
    if (depth < 40) for (const child of node.childNodes) for (const k of walk(child, depth + 1)) kids.push(k);
    const t = MAP[node.tagName];
    if (!t) return kids;
    if (t === 'a') return node.href ? [{ t, href: node.href, c: kids }] : kids;
    if (t === 'img') {
      const src = node.currentSrc || node.src || node.getAttribute('data-src') || '';
      return [{ t, src, alt: node.alt || '' }];
    }
    return [{ t, c: kids }];
  };
`;

export function readerScript(): string {
  return `(() => { try {
    const ReadabilityClass = (() => { const module = { exports: {} }; ${readabilitySource}; return module.exports; })();
    const readerable = (() => { const module = { exports: {} }; ${readerableSource}; return module.exports.isProbablyReaderable || module.exports; })();
    ${WALKER}
    const robots = [...document.querySelectorAll('meta[name="robots"], meta[name="googlebot"]')].map((m) => (m.getAttribute('content') || '').toLowerCase()).join(',');
    const looksLikeArticle = typeof readerable === 'function' ? readerable(document) : true;
    const copy = document.cloneNode(true);
    const article = new ReadabilityClass(copy, { serializer: (el) => el, keepClasses: false }).parse();
    if (!article || !article.content) return { found: false, looksLikeArticle, noArchive: /noarchive|none/.test(robots) };
    return {
      found: true,
      looksLikeArticle,
      noArchive: /noarchive|none/.test(robots),
      title: article.title || document.title || '',
      byline: article.byline || null,
      siteName: article.siteName || null,
      lang: article.lang || document.documentElement.lang || null,
      dir: article.dir || null,
      excerpt: article.excerpt || null,
      publishedTime: article.publishedTime || null,
      nodes: walk(article.content, 0),
    };
  } catch (error) {
    return { found: false, looksLikeArticle: false, noArchive: false, error: String((error && error.message) || error).slice(0, 300) };
  } })()`;
}

export interface ExtractResult {
  found: boolean;
  looksLikeArticle: boolean;
  noArchive: boolean;
  title?: unknown;
  byline?: unknown;
  siteName?: unknown;
  lang?: unknown;
  dir?: unknown;
  excerpt?: unknown;
  publishedTime?: unknown;
  nodes?: unknown;
  /** Set when the script itself failed. */
  error?: string;
}
