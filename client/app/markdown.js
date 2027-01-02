/* KjmMarkdown —— 离线轻量 Markdown + LaTeX 行内公式渲染器
 * 题面、教程文章、解题引导统一入口，零外部依赖。
 * 先转义再解析，只输出受控 HTML 标签。 */
(function () {
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  // 把已转义的 LaTeX 片段转成可读文本 / HTML
  function tex(x) {
    x = x.replace(/\\text\{([^{}]*)\}/g, '$1')
      .replace(/\\mathrm\{([^{}]*)\}/g, '$1')
      .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '($1)/($2)')
      .replace(/\\dfrac\{([^{}]*)\}\{([^{}]*)\}/g, '($1)/($2)')
      .replace(/\\sqrt\{([^{}]*)\}/g, '√($1)')
      .replace(/\\sum/g, '∑').replace(/\\prod/g, '∏')
      .replace(/\\begin\{array\}\{[^}]*\}/g, '')
      .replace(/\\end\{array\}/g, '')
      .replace(/\\hline/g, '')
      .replace(/\\xrightarrow\{([^{}]*)\}/g, ' → $1 ')
      .replace(/\\(?:le|leq)/g, '≤').replace(/\\(?:ge|geq)/g, '≥')
      .replace(/\\times/g, '×').replace(/\\div/g, '÷')
      .replace(/\\cdots/g, '⋯').replace(/\\ldots/g, '…')
      .replace(/\\neq/g, '≠').replace(/\\approx/g, '≈').replace(/\\infty/g, '∞')
      .replace(/\\(?:to|rightarrow|Rightarrow)/g, '→')
      .replace(/\\(?:left|right|displaystyle|big|Big)/g, '')
      .replace(/\\(?:,|;|!|:)/g, ' ')
      .replace(/\\\\/g, '<br>')
      .replace(/\\&/g, '&amp;')
      .replace(/\\([A-Za-z]+)/g, '$1');
    x = x.replace(/_\{([^{}]+)\}/g, '<sub>$1</sub>')
      .replace(/\^\{([^{}]+)\}/g, '<sup>$1</sup>');
    x = x.replace(/_\{?([A-Za-z0-9])\}?/g, '<sub>$1</sub>')
      .replace(/\^\{?([A-Za-z0-9])\}?/g, '<sup>$1</sup>');
    return x.trim();
  }
  function looksMath(a) {
    var t = String(a || '').trim();
    if (!t || t.length > 60) return false;
    if (/[，。；：、！？（）【】]/.test(t)) return false;
    if (/[\u4e00-\u9fa5]{3,}/.test(t)) return false;
    return true;
  }
  // 提取公式并用占位符保护，避免被 Markdown 解析破坏
  function protectMath(raw) {
    var tokens = [];
    var s = String(raw == null ? '' : raw).replace(/\r\n/g, '\n');
    s = s.replace(/\$\$([\s\S]+?)\$\$/g, function (_, a) {
      tokens.push('<div class="md-math">' + tex(esc(a)) + '</div>');
      return '\u0000M' + (tokens.length - 1) + '\u0000';
    });
    // 只把真正像公式的 $...$ 转换；密码字符里的孤立 $ 与中文长句原样保留
    s = s.replace(/(^|[^\\A-Za-z0-9])\$([^$\n]+?)\$(?!\d)/g, function (all, pre, a) {
      if (!looksMath(a)) return all;
      tokens.push('<span class="md-math">' + tex(esc(a)) + '</span>');
      return pre + '\u0000M' + (tokens.length - 1) + '\u0000';
    });
    return { s: s, tokens: tokens };
  }
  function splitRow(ln) {
    return ln.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(function (c) { return c.trim(); });
  }
  function isBlock(ln) {
    return /^\s*```/.test(ln) || /^\s*#{1,6}\s+/.test(ln) ||
      /^\s*(?:---+|\*\*\*+|___+)\s*$/.test(ln) || /^\s*>\s?/.test(ln) ||
      /^\s*[-*+]\s+/.test(ln) || /^\s*\d+[.)]\s+/.test(ln) ||
      /^\s*\|.*\|\s*$/.test(ln);
  }
  function inline(s) {
    var t = esc(s), codes = [];
    t = t.replace(/`([^`\n]+)`/g, function (_, c) {
      codes.push('<code>' + c + '</code>');
      return '\u0000C' + (codes.length - 1) + '\u0000';
    });
    t = t.replace(/!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g, '<img alt="$1" src="$2">');
    t = t.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    t = t.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
      .replace(/__([^_\n]+)__/g, '<strong>$1</strong>')
      .replace(/(^|[^*\w])\*([^*\n]+)\*/g, '$1<em>$2</em>')
      .replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
    t = t.replace(/\u0000C(\d+)\u0000/g, function (_, k) { return codes[Number(k)] || ''; });
    return t;
  }
  function render(src) {
    var p = protectMath(src), lines = p.s.split('\n'), out = [], i = 0;
    while (i < lines.length) {
      var ln = lines[i], m;
      if (/^\s*```/.test(ln)) {
        var lang = ln.replace(/^\s*```\s*/, '').replace(/[^a-zA-Z0-9_-]/g, ''), buf = [];
        i++;
        while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) { buf.push(esc(lines[i])); i++; }
        if (i < lines.length) i++;
        out.push('<pre><code' + (lang ? ' class="lang-' + lang + '"' : '') + '>' + buf.join('\n') + '</code></pre>');
        continue;
      }
      if (/^\s*\|.*\|\s*$/.test(ln) && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
        var head = splitRow(ln); i += 2;
        var rows = [];
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { rows.push(splitRow(lines[i])); i++; }
        out.push('<table><thead><tr>' + head.map(function (c) { return '<th>' + inline(c) + '</th>'; }).join('') +
          '</tr></thead><tbody>' + rows.map(function (r) {
            return '<tr>' + r.map(function (c) { return '<td>' + inline(c) + '</td>'; }).join('') + '</tr>';
          }).join('') + '</tbody></table>');
        continue;
      }
      if ((m = /^\s*(#{1,6})\s+(.*)$/.exec(ln))) {
        out.push('<h' + m[1].length + '>' + inline(m[2]) + '</h' + m[1].length + '>'); i++; continue;
      }
      if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(ln)) { out.push('<hr>'); i++; continue; }
      if (/^\s*>\s?/.test(ln)) {
        var q = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) { q.push(lines[i].replace(/^\s*>\s?/, '')); i++; }
        out.push('<blockquote>' + render(q.join('\n')) + '</blockquote>'); continue;
      }
      var ul = /^\s*[-*+]\s+(.*)$/, ol = /^\s*\d+[.)]\s+(.*)$/;
      if (ul.test(ln) || ol.test(ln)) {
        var ordered = ol.test(ln), re = ordered ? ol : ul, items = [];
        while (i < lines.length && re.test(lines[i])) { items.push('<li>' + inline(re.exec(lines[i])[1]) + '</li>'); i++; }
        out.push('<' + (ordered ? 'ol' : 'ul') + '>' + items.join('') + '</' + (ordered ? 'ol' : 'ul') + '>');
        continue;
      }
      var para = [];
      while (i < lines.length && !isBlock(lines[i])) { para.push(inline(lines[i])); i++; }
      if (para.length) out.push('<p>' + para.join('<br>') + '</p>');
      else { out.push('<p></p>'); i++; }
    }
    return out.join('\n').replace(/\u0000M(\d+)\u0000/g, function (_, k) { return p.tokens[Number(k)] || ''; });
  }
  window.KjmMarkdown = { render: render, inline: inline, tex: tex, esc: esc };
})();
