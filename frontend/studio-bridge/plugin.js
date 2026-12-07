import path from 'node:path';

const EXCLUDED_PATH_RE = /(?:^|\/)(?:admin\/|Admin\.vue$|Login\.vue$|NewsletterAction\.vue$)/i;
const SKIP_TAG_RE = /^(?:template|slot|component|transition|transition-group|keep-alive|teleport|suspense|router-view|router-link|script|style|svg|path|circle|rect|line|polygon|polyline|g|defs|clippath|lineargradient|stop)$/i;
const DB_COMPONENT_RE = /(ConcertSection|News|Projects|Music|Videos|Equipment|Download|Contact)/i;

/**
 * Injects data-studio-source and data-studio-component onto native HTML elements inside Vue SFC <template>.
 * Only active when VITE_STUDIO_BRIDGE=true (excluded from production builds per #31).
 */
export function injectStudioSourceMetadata(code, relPath) {
  const tplStart = code.indexOf('<template');
  const tplEnd = code.lastIndexOf('</template>');
  if (tplStart === -1 || tplEnd === -1 || tplEnd <= tplStart) return code;

  const openEnd = code.indexOf('>', tplStart);
  if (openEnd === -1) return code;

  const before = code.slice(0, openEnd + 1);
  const templateBody = code.slice(openEnd + 1, tplEnd);
  const after = code.slice(tplEnd);

  const componentName = path.basename(relPath, '.vue');
  const isDbComponent = DB_COMPONENT_RE.test(componentName);
  const baseLine = code.slice(0, openEnd + 1).split('\n').length;

  let out = '';
  let i = 0;
  let lineNumber = baseLine;

  while (i < templateBody.length) {
    const ch = templateBody[i];

    // Skip HTML comments <!-- ... -->
    if (templateBody.startsWith('<!--', i)) {
      const commentEnd = templateBody.indexOf('-->', i + 4);
      const end = commentEnd === -1 ? templateBody.length : commentEnd + 3;
      const chunk = templateBody.slice(i, end);
      lineNumber += chunk.split('\n').length - 1;
      out += chunk;
      i = end;
      continue;
    }

    // Match opening HTML tag <tagname ...>
    if (ch === '<' && /[a-z]/.test(templateBody[i + 1] || '')) {
      let j = i + 1;
      while (j < templateBody.length && /[a-z0-9-]/.test(templateBody[j])) j++;
      const tagName = templateBody.slice(i + 1, j);
      const nextChar = templateBody[j] || '';

      if (nextChar === '' || /[\s/>]/.test(nextChar)) {
        // Scan to the real closing '>' while respecting quoted attribute strings
        let k = j;
        let quote = null;
        while (k < templateBody.length) {
          const c = templateBody[k];
          if (quote) {
            if (c === '\\') {
              k += 2;
              continue;
            }
            if (c === quote) quote = null;
          } else {
            if (c === '"' || c === "'") {
              quote = c;
            } else if (c === '>') {
              break;
            }
          }
          k++;
        }

        if (k < templateBody.length && templateBody[k] === '>') {
          const rawTag = templateBody.slice(i, k + 1);
          const tagStartLine = lineNumber;
          lineNumber += rawTag.split('\n').length - 1;

          if (!SKIP_TAG_RE.test(tagName) && !rawTag.includes('data-studio-source=')) {
            const selfClose = rawTag.endsWith('/>');
            const insertPos = selfClose ? rawTag.length - 2 : rawTag.length - 1;
            const dbAttr = isDbComponent ? ' data-studio-db="true"' : '';
            const injected = ` data-studio-source="${relPath}:${tagStartLine}" data-studio-component="${componentName}"${dbAttr}`;
            out += rawTag.slice(0, insertPos) + injected + rawTag.slice(insertPos);
          } else {
            out += rawTag;
          }
          i = k + 1;
          continue;
        }
      }
    }

    if (ch === '\n') lineNumber++;
    out += ch;
    i++;
  }

  return before + out + after;
}

const BRIDGE_RUNTIME_SCRIPT = `
(function () {
  if (window.__TWIIIINS_STUDIO_BRIDGE__) return;
  window.__TWIIIINS_STUDIO_BRIDGE__ = true;

  var mode = 'browse';
  var taggedIds = new Set();
  var hoverEl = null;

  var style = document.createElement('style');
  style.textContent = [
    '.tw-studio-hover { outline: 2px dashed #815D47 !important; outline-offset: 3px !important; cursor: crosshair !important; }',
    '.tw-studio-hover-db { outline: 2px dashed #2563EB !important; outline-offset: 3px !important; cursor: crosshair !important; }',
    '.tw-studio-tagged { outline: 2px solid #943C31 !important; outline-offset: 3px !important; background-color: rgba(148,60,49,0.06) !important; }'
  ].join('\\n');
  document.head.appendChild(style);

  function findStudioTarget(el) {
    while (el && el !== document.body) {
      if (el.getAttribute && el.getAttribute('data-studio-source')) return el;
      el = el.parentElement;
    }
    return null;
  }

  function clearHover() {
    if (!hoverEl) return;
    hoverEl.classList.remove('tw-studio-hover', 'tw-studio-hover-db');
    hoverEl = null;
  }

  function syncTaggedHighlights() {
    document.querySelectorAll('.tw-studio-tagged').forEach(function (el) {
      el.classList.remove('tw-studio-tagged');
    });
    if (taggedIds.size === 0) return;
    document.querySelectorAll('[data-studio-source]').forEach(function (el) {
      var id = el.getAttribute('data-studio-source');
      if (taggedIds.has(id)) el.classList.add('tw-studio-tagged');
    });
  }

  function notifyRoute() {
    window.parent.postMessage({ type: 'STUDIO_ROUTE_CHANGED', path: window.location.pathname }, '*');
  }

  document.addEventListener('mouseover', function (e) {
    if (mode !== 'select') return;
    var target = findStudioTarget(e.target);
    if (target === hoverEl) return;
    clearHover();
    if (!target) return;
    hoverEl = target;
    var isDb = target.getAttribute('data-studio-db') === 'true';
    target.classList.add(isDb ? 'tw-studio-hover-db' : 'tw-studio-hover');
  }, true);

  document.addEventListener('mouseout', function (e) {
    if (mode !== 'select') return;
    if (hoverEl && !hoverEl.contains(e.relatedTarget)) clearHover();
  }, true);

  document.addEventListener('click', function (e) {
    if (mode !== 'select') return;
    var target = findStudioTarget(e.target);
    if (!target) return;
    e.preventDefault();
    e.stopPropagation();

    var source = target.getAttribute('data-studio-source');
    var component = target.getAttribute('data-studio-component') || 'Element';
    var isDbBound = target.getAttribute('data-studio-db') === 'true';
    var rawText = (target.innerText || '').trim().replace(/\\s+/g, ' ').slice(0, 36);
    var label = rawText ? component + ' · ' + rawText : component + ' <' + target.tagName.toLowerCase() + '>';
    var cs = window.getComputedStyle(target);

    window.parent.postMessage({
      type: 'STUDIO_ELEMENT_CLICKED',
      tag: {
        id: source,
        label: label,
        source: source,
        component: component,
        tagName: target.tagName.toLowerCase(),
        isDbBound: isDbBound,
        computedStyle: {
          color: cs.color,
          fontSize: cs.fontSize,
          fontWeight: cs.fontWeight,
          padding: cs.padding,
          margin: cs.margin
        }
      }
    }, '*');
  }, true);

  window.addEventListener('message', function (event) {
    var msg = event.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'STUDIO_SET_MODE') {
      mode = msg.mode === 'select' ? 'select' : 'browse';
      clearHover();
    } else if (msg.type === 'STUDIO_SYNC_TAGS' && Array.isArray(msg.tagIds)) {
      taggedIds = new Set(msg.tagIds);
      syncTaggedHighlights();
    } else if (msg.type === 'STUDIO_NAVIGATE' && typeof msg.path === 'string') {
      if (/^\\/(admin|login)/i.test(msg.path)) return;
      if (window.location.pathname !== msg.path) {
        window.history.pushState({}, '', msg.path);
        window.dispatchEvent(new PopStateEvent('popstate'));
        setTimeout(function () {
          syncTaggedHighlights();
          notifyRoute();
        }, 120);
      }
    }
  });

  window.addEventListener('popstate', notifyRoute);
  window.parent.postMessage({ type: 'STUDIO_BRIDGE_READY', path: window.location.pathname }, '*');
})();
`;

export function studioBridgePlugin() {
  const rootDir = process.cwd();
  return {
    name: 'twiiiins-studio-bridge',
    enforce: 'pre',
    transform(code, id) {
      if (!id.endsWith('.vue')) return null;
      const relPath = path.relative(rootDir, id).replaceAll('\\', '/');
      if (!relPath.startsWith('src/')) return null;
      if (EXCLUDED_PATH_RE.test(relPath)) return null;
      const next = injectStudioSourceMetadata(code, relPath);
      return next === code ? null : { code: next, map: null };
    },
    transformIndexHtml(html) {
      return {
        html,
        tags: [
          {
            tag: 'script',
            attrs: { 'data-studio-bridge': 'true' },
            children: BRIDGE_RUNTIME_SCRIPT,
            injectTo: 'body'
          }
        ]
      };
    }
  };
}
