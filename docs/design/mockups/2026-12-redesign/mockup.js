/* VWB redesign mockups (2026-12): the shared shell, drawn from data so every frame shows the same sidebar.
 *
 * Protótipo visual, não funcional. No framework, no build step, no network.
 * The icon paths are adapted from karemdm/activelabel (Apache-2.0), src/activelabel/web/static/js/shell/dom.js;
 * the shell markup (sidebar, stepper, top bar) follows activelabel templates/base.html and js/cv/project/stepper.js.
 *
 * How a page works:
 * - Each frame is a <template class="mk-frame"> with data-w, data-h, data-title and data-shell.
 * - Opened plainly, the page shows a note bar, a theme toggle and one iframe per frame, at the frame's size.
 * - Opened with ?only=<id>, the page draws only that frame, full viewport, so the real breakpoints of the copied
 *   activelabel CSS apply (a 375 px frame gets the phone rules). The screenshots use this mode.
 */
(function () {
  'use strict';

  /* ---------- icons (24 px grid, stroke) ---------- */
  const ICONS = {
    grid: '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>',
    flow: '<rect x="3" y="4" width="7" height="6" rx="1.5"/><rect x="14" y="14" width="7" height="6" rx="1.5"/><path d="M6.5 10v2.5a2.5 2.5 0 0 0 2.5 2.5h5"/>',
    images: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m21 16-5-5-8 8"/>',
    filter: '<path d="M4 5h16l-6 7v6l-4 2v-8z"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    chart: '<path d="M4 20V4M4 20h16M8 15l4-5 3 3 5-7"/>',
    box: '<path d="M7 4H4v3M17 4h3v3M7 20H4v-3M17 20h3v-3M8 8h8v8H8z"/>',
    target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
    wand: '<path d="m4 20 11-11"/><path d="m13 7 4 4"/><path d="M18 3v3M16.5 4.5h3M7 3v2M6 4h2"/>',
    scan: '<path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3"/><circle cx="12" cy="12" r="3"/><path d="M5.5 12s2.5-4.5 6.5-4.5 6.5 4.5 6.5 4.5-2.5 4.5-6.5 4.5S5.5 12 5.5 12z"/>',
    activity: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.2.9-1.2 1.7v.4M12 16.8v.2"/>',
    moon: '<path d="M20 14A8 8 0 0 1 10 4a8 8 0 1 0 10 10z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5"/>',
    chevron: '<path d="m6 9 6 6 6-6"/>',
    right: '<path d="m9 6 6 6-6 6"/>',
    left: '<path d="m15 6-6 6 6 6"/>',
    more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    check: '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 3 3 5-6"/>',
    error: '<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>',
    warning: '<path d="M12 3 2 20h20z"/><path d="M12 10v5M12 17.5v.5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    hand: '<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11M11 10V4.5a1.5 1.5 0 0 1 3 0V11M14 10.5V6a1.5 1.5 0 0 1 3 0v8a7 7 0 0 1-7 7h-.5a6 6 0 0 1-4.6-2.2L3.3 16a1.6 1.6 0 0 1 2.4-2.1L8 16"/>',
    upload: '<path d="M12 16V4M7 9l5-5 5 5M4 16v4h16v-4"/>',
    download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    external: '<path d="M14 4h6v6M20 4l-9 9M18 14v5H5V6h5"/>',
    play: '<path d="M7 5v14l12-7z"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="5" cy="6" r="1"/><circle cx="5" cy="12" r="1"/><circle cx="5" cy="18" r="1"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
    trash: '<path d="M4 7h16M10 7V4h4v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
    undo: '<path d="M9 15 4 10l5-5"/><path d="M4 10h11a5 5 0 0 1 0 10h-4"/>',
    redo: '<path d="m15 15 5-5-5-5"/><path d="M20 10H9a5 5 0 0 0 0 10h4"/>',
    fit: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
    minus: '<path d="M5 12h14"/>',
    detection: '<rect x="4" y="6" width="16" height="12" rx="1" stroke-dasharray="3 2"/><path d="M4 6h4M4 6v4M20 18h-4M20 18v-4"/>',
    classification: '<path d="M4 4h8l8 8-8 8-8-8z"/><circle cx="8.5" cy="8.5" r="1.2"/>',
    segmentation: '<path d="M5 15 3 8l6-4 5 3 6 1-2 8-7 3z"/>',
    slice: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18M3 9h18M3 15h18"/>',
    crop: '<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M2 6h14a2 2 0 0 1 2 2v14"/>',
    report: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h7M9 16h5"/>',
    split: '<path d="M4 6h6l4 6-4 6H4M14 12h6"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    pause: '<path d="M8 5v14M16 5v14"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="1.5"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    star: '<path d="m12 4 2.5 5 5.5.8-4 3.9.9 5.5L12 16.6l-4.9 2.6.9-5.5-4-3.9 5.5-.8z"/>',
    merge: '<rect x="3" y="4" width="10" height="8" rx="1"/><rect x="9" y="10" width="10" height="8" rx="1" stroke-dasharray="2.5 2"/><path d="m16 5 3 3-3 3"/>',
    tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.4"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
    file: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5"/>',
    video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3"/>',
    cpu: '<rect x="6" y="6" width="12" height="12" rx="1.5"/><rect x="9.5" y="9.5" width="5" height="5"/><path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3"/>',
    link: '<path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>',
  };

  /** An icon as a decorative span, as activelabel's `icon()`. */
  function icon(name, size) {
    const s = size || 18;
    return `<span class="icon icon-${name}" aria-hidden="true"><svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg></span>`;
  }
  window.mkIcon = icon;

  /* ---------- the sample project: "Inspeção de peças" ---------- */
  /**
   * The project sidebar of D1 (amended in v2), in order. Each step has `rel`, the release that ships it (D5): the
   * R1 frame hides the later ones. Phases of the sample story:
   * - "before": workflow v12, Avaliar not used yet (01, 02, 05);
   * - "after": Avaliar added, never run, v13 (04, 06, 08);
   * - "evaluated": later the same day, run 5 finished and Avaliar ran (07);
   * - "new": a brand-new project with no images (02 first run);
   * - "r1": the same project as it looks when only R1 is shipped (01 R1 frame).
   */
  function projectNav(phase) {
    if (phase === 'new') {
      return [
        { id: 'overview', label: 'Visão geral', icon: 'grid', rel: 1 },
        { id: 'workflow', label: 'Workflow', icon: 'flow', rel: 1, metric: '1', status: '1 bloco, v1' },
        { group: 'Preparar' },
        { id: 'data', label: 'Dados', icon: 'images', rel: 1, state: 'todo', metric: '0', status: 'Nenhuma imagem ainda' },
        { id: 'curation', label: 'Curadoria', icon: 'filter', rel: 2, unused: true, quiet: true, status: 'Ainda não está no workflow' },
        { id: 'annotate', label: 'Anotar', icon: 'edit', rel: 3, unused: true, quiet: true, status: 'Ainda não está no workflow' },
        { group: 'Ensinar e medir' },
        { id: 'train', label: 'Treinar', icon: 'chart', rel: 4, unused: true, quiet: true, status: 'Ainda não está no workflow' },
        { id: 'models', label: 'Modelos', icon: 'box', rel: 1, unused: true, quiet: true, status: 'Nenhuma versão ainda' },
        { id: 'evaluate', label: 'Avaliar', icon: 'target', rel: 1, unused: true, quiet: true, status: 'Ainda não está no workflow' },
        { group: 'Aplicar' },
        { id: 'predict', label: 'Predizer', icon: 'scan', rel: 1, unused: true, quiet: true, status: 'Ainda não está no workflow' },
      ];
    }
    const after = phase === 'after' || phase === 'evaluated';
    const done = phase === 'evaluated';
    const r1 = phase === 'r1';
    const evaluate = done
      ? { id: 'evaluate', label: 'Avaliar', icon: 'target', rel: 1, state: 'done', metric: '0,603', status: 'm4 no teste: mAP50-95 0,603' }
      : after
        ? { id: 'evaluate', label: 'Avaliar', icon: 'target', rel: 1, state: 'todo', metric: 'novo', status: 'Bloco novo, ainda não executado' }
        : r1
          ? { id: 'evaluate', label: 'Avaliar', icon: 'target', rel: 1, state: 'done', metric: '0,603', status: 'YOLO11s no conjunto de medida' }
          : { id: 'evaluate', label: 'Avaliar', icon: 'target', rel: 1, unused: true, status: 'Ainda não está no workflow' };
    return [
      { id: 'overview', label: 'Visão geral', icon: 'grid', rel: 1 },
      { id: 'workflow', label: 'Workflow', icon: 'flow', rel: 1, metric: r1 ? '10' : after ? '13' : '12', status: r1 ? '10 blocos, v6' : after ? '13 blocos, v13' : '12 blocos, v12' },
      { group: 'Preparar' },
      { id: 'data', label: 'Dados', icon: 'images', rel: 1, state: 'done', metric: '12.480', status: r1 ? '12.480 imagens e 1 conjunto de medida' : '12.480 imagens em 3 tasks' },
      { id: 'curation', label: 'Curadoria', icon: 'filter', rel: 2, state: 'attention', metric: '37', status: '37 achados para decidir' },
      { id: 'annotate', label: 'Anotar', icon: 'edit', rel: 3, state: 'attention', metric: '68%', status: '68% · 112 sugestões' },
      { group: 'Ensinar e medir' },
      {
        id: 'train', label: 'Treinar', icon: 'chart', rel: 4, state: done ? 'done' : 'busy', status: done ? '2 blocos · nenhum rodando' : '2 blocos · 1 rodando',
        lines: [
          done
            ? { id: 'train-yolo', label: 'YOLO11s · peças', state: 'done', metric: 'm5', status: 'Concluído, versão m5' }
            : { id: 'train-yolo', label: 'YOLO11s · peças', state: 'busy', metric: '62%', status: 'Rodando, época 31 de 50' },
          { id: 'train-convnext', label: 'ConvNeXt-T · defeitos', state: 'done', metric: 'm2', status: 'Concluído, versão m2' },
        ],
      },
      { id: 'models', label: 'Modelos', icon: 'box', rel: 1, state: 'done', metric: r1 ? '2' : done ? '7' : '6', status: r1 ? '2 modelos importados' : done ? '7 versões, 1 importada' : '6 versões, 1 importada' },
      evaluate,
      { group: 'Aplicar' },
      {
        id: 'predict', label: 'Predizer', icon: 'scan', rel: 1, state: 'attention', status: '2 blocos · 1 com erro',
        lines: [
          { id: 'predict-dez', label: 'Lote de dezembro', state: 'failed', metric: 'Falhou', status: 'Falhou às 07:10' },
          { id: 'predict-cascade', label: 'Cascata · painéis', state: 'done', metric: 'Em dia', status: 'Atualizado' },
        ],
      },
    ];
  }
  /** The steps a release does not ship yet: the R1 frame hides them and names them in one quiet line. */
  function visibleNav(phase) {
    const nav = projectNav(phase);
    if (phase !== 'r1') return { nav, later: [] };
    const later = nav.filter((i) => i.rel > 1).map((i) => i.label);
    const kept = nav.filter((i) => !i.rel || i.rel === 1);
    return { nav: kept, later };
  }

  function stepButton(item, current) {
    const isCurrent = item.id === current;
    const state = item.unused ? 'unused' : (item.state || 'todo');
    const right = item.unused
      ? (item.quiet ? '' : '<span class="mk-add" aria-hidden="true">+ Adicionar</span>')
      : state === 'busy'
        ? '<span class="step-pulse" aria-hidden="true"></span>'
        : `<span class="step-metric${item.metric ? '' : ' is-none'}" aria-hidden="true">${item.metric || ''}</span>`;
    const cls = ['step', `is-${state}`];
    if (item.unused) cls.push('mk-unused');
    if (isCurrent) cls.push('current');
    if (item.lines) cls.push('mk-has-lines');
    if (item.lines && item.lines.some((l) => l.id === current)) cls.push('mk-has-current');
    let html = `<button type="button" class="${cls.join(' ')}" data-step="${item.id}"${isCurrent ? ' aria-current="page"' : ''} title="${item.label}${item.status ? ' · ' + item.status : ''}">`
      + `<span class="step-num" aria-hidden="true">${icon(item.icon, 12)}</span>`
      + `<span class="step-title">${item.label}</span>${right}`
      + `<span class="sr-only">${item.status || ''}</span></button>`;
    if (item.lines) {
      html += `<div class="mk-sublines" role="group" aria-label="Blocos de ${item.label}">`
        + item.lines.map((line) => {
          const cur = line.id === current;
          return `<button type="button" class="mk-subline is-${line.state}${cur ? ' current' : ''}"${cur ? ' aria-current="page"' : ''} title="${item.label} · ${line.label} · ${line.status}">`
            + `<span class="mk-sub-dot" aria-hidden="true"></span><span class="mk-sub-title">${line.label}</span>`
            + `<span class="mk-sub-metric">${line.metric}</span><span class="sr-only">${line.status}</span></button>`;
        }).join('') + '</div>';
    }
    return html;
  }

  const BRAND_SVG = '<svg class="brand-mark" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3"/><path d="M6 12s2.4-4.2 6-4.2 6 4.2 6 4.2-2.4 4.2-6 4.2S6 12 6 12z"/><circle cx="12" cy="12" r="1.6"/></g></svg>';
  function brand() {
    return `<a class="brand" href="#">${BRAND_SVG}<span>Vision Workflow Builder</span></a>`;
  }
  function sideLink(id, label, ic, current) {
    return `<a class="side-link" href="#"${current === id ? ' aria-current="page"' : ''}>${icon(ic).replace('class="icon', 'class="side-icon icon')}<span class="side-label">${label}</span></a>`;
  }

  /** The global area: only outside a project. Inside one, a single way back to the list takes its place (A1). */
  function globalNav(current) {
    return `<nav class="side-nav" aria-label="Menu principal">${sideLink('projects', 'Projetos', 'folder', current)}${sideLink('activity', 'Atividades', 'activity', current)}${sideLink('settings', 'Configurações', 'sliders', current)}</nav>`;
  }
  function backNav() {
    return `<nav class="side-nav mk-back-nav" aria-label="Voltar">${sideLink('', 'Todos os projetos', 'left', 'x')}</nav>`;
  }

  function projectBlock(current, phase) {
    const { nav, later } = visibleNav(phase);
    const out = [];
    let group = null;
    const flush = () => { if (group) { if (group.items.length) out.push(`<div class="step-group" role="group" aria-label="${group.title}"><p class="step-group-title">${group.title}</p>${group.items.join('')}</div>`); group = null; } };
    const top = [];
    nav.forEach((item) => {
      if (item.group) { flush(); group = { title: item.group, items: [] }; return; }
      const html = stepButton(item, current);
      if (group) group.items.push(html); else top.push(html);
    });
    flush();
    const laterLine = later.length ? `<p class="mk-later" title="Chegam nas próximas entregas">Em próximas versões: ${later.join(', ').replace(/, ([^,]*)$/, ' e $1')}</p>` : '';
    const idle = phase === 'new';
    const settings = `<div class="step-settings">`
      + `<button type="button" class="step is-todo mk-plain${current === 'p-activity' ? ' current' : ''}"${current === 'p-activity' ? ' aria-current="page"' : ''} title="Atividades deste projeto (a página Atividades com o filtro do projeto)"><span class="step-num mk-ring-plain" aria-hidden="true">${icon('activity', 12)}</span><span class="step-title">Atividades</span>${idle ? '' : '<span class="step-metric">2</span><span class="sr-only">2 em andamento: 1 rodando, 1 na fila</span>'}</button>`
      + `<button type="button" class="step is-todo mk-plain${current === 'p-settings' ? ' current' : ''}"${current === 'p-settings' ? ' aria-current="page"' : ''}><span class="step-num mk-ring-plain" aria-hidden="true">${icon('gear', 12)}</span><span class="step-title">Configurações do projeto</span></button>`
      + `</div>`;
    return `<div class="side-project"><div class="stepper"><div class="step-group">${top.join('')}</div>${out.join('')}${laterLine}${settings}</div></div>`;
  }

  function sidebar(opts) {
    const collapse = `<button type="button" class="side-link side-collapse" aria-expanded="${opts.collapsed ? 'false' : 'true'}">${icon('sliders').replace('icon-sliders', 'icon-collapse').replace(ICONS.sliders, '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M16 10l-2 2 2 2"/>').replace('class="icon', 'class="side-icon icon')}<span class="side-label">${opts.collapsed ? 'Expandir menu' : 'Recolher menu'}</span></button>`;
    const isProject = opts.shell === 'project';
    const foot = `<div class="side-foot">${isProject ? sideLink('', 'Configurações do app', 'sliders', 'x') : ''}${collapse}</div>`;
    const top = isProject ? backNav() : globalNav(opts.current);
    const project = isProject ? projectBlock(opts.current, opts.phase) : '';
    return `<aside class="sidebar" id="sidebar">${brand()}${top}${project}${foot}</aside>`;
  }

  function crumbs(opts) {
    const items = [];
    if (opts.shell === 'project') {
      items.push(`<li class="mk-crumb-projects"><a href="#">Projetos</a></li>`);
      items.push(`<li class="crumb-switch"><span class="proj-switch linked"><a class="crumb-switch-link" href="#">${opts.project}</a><button type="button" class="crumb-switch-btn" aria-label="Trocar de projeto">${icon('chevron', 16)}</button></span></li>`);
    }
    (opts.crumb || '').split('›').map((s) => s.trim()).filter(Boolean).forEach((c, i, all) => {
      items.push(i === all.length - 1 ? `<li><span aria-current="page">${c}</span></li>` : `<li><a href="#">${c}</a></li>`);
    });
    return `<nav class="crumbs" aria-label="Caminho"><ol>${items.join('')}</ol></nav>`;
  }

  function topbar(opts) {
    const dark = document.documentElement.dataset.theme === 'dark';
    const back = opts.shell === 'project'
      ? `<a class="icon-btn mk-phone-back" href="#" aria-label="Todos os projetos">${icon('left', 20)}</a>`
      : '';
    return `<header class="topbar"><div class="topbar-inner">`
      + `<button type="button" class="icon-btn menu-btn" aria-label="Menu">${icon('menu', 20)}</button>`
      + back
      + `<a class="brand topbar-brand" href="#" aria-label="Vision Workflow Builder">${BRAND_SVG}</a>`
      + crumbs(opts)
      + `<div class="topbar-tools">`
      + `<button type="button" class="search-btn" aria-label="Buscar (Ctrl K)">${icon('search', 16)}<span class="search-btn-label" aria-hidden="true">Buscar</span><kbd class="search-kbd" aria-hidden="true">Ctrl K</kbd></button>`
      + (opts.idle
        ? `<button type="button" class="icon-btn queue-btn" aria-expanded="false" aria-label="Atividades: nada rodando">${icon('activity', 20)}</button>`
        : `<button type="button" class="icon-btn queue-btn is-running${opts.queueOpen ? ' mk-pressed' : ''}" aria-expanded="${opts.queueOpen ? 'true' : 'false'}" aria-label="Atividades: 2 em andamento (1 rodando, 1 na fila), 1 com erro">${icon('activity', 20)}<span class="queue-count">2</span><span class="queue-alert"></span></button>`)
      + `<button type="button" class="icon-btn mk-help-btn" aria-label="Ajuda desta tela">${icon('help', 20)}</button>`
      + `<div class="lang-switch" role="group" aria-label="Idioma"><a href="#" lang="en">EN</a><a href="#" lang="pt" aria-current="true">PT</a></div>`
      + `<button type="button" class="icon-btn mk-theme-btn" aria-label="Tema claro ou escuro">${icon(dark ? 'sun' : 'moon', 20)}</button>`
      + `</div></div></header>`;
  }

  /** Does any entry the phone hides behind "Mais" need a look? Then Mais carries a dot (N9). */
  function moreNeedsLook(phase) {
    return projectNav(phase).some((i) => ['curation', 'annotate', 'train', 'models', 'evaluate', 'predict', 'data'].includes(i.id)
      && (i.state === 'attention' || i.state === 'failed' || (i.lines || []).some((l) => l.state === 'failed')));
  }

  function bottombar(opts) {
    const project = opts.shell === 'project';
    const items = project
      ? [['overview', 'Visão geral', 'grid'], ['workflow', 'Workflow', 'flow'], ['p-activity', 'Atividades', 'activity'], ['more', 'Mais', 'more']]
      : [['projects', 'Projetos', 'folder'], ['activity', 'Atividades', 'activity'], ['settings', 'Configurações', 'sliders']];
    const cur = opts.sheet ? 'more' : opts.bottom || opts.current;
    const look = project && moreNeedsLook(opts.phase);
    return `<nav class="mk-bottombar" aria-label="${project ? 'Navegação do projeto' : 'Navegação'}">` + items.map(([id, label, ic]) => {
      const badge = id === 'p-activity' && !opts.idle ? '<span class="mk-bb-badge">2</span>' : '';
      const dot = id === 'more' && look ? '<span class="mk-bb-dot" aria-hidden="true"></span><span class="sr-only">, há passos pedindo atenção</span>' : '';
      return `<a href="#" class="mk-bb-item"${id === cur ? ' aria-current="page"' : ''}>${icon(ic, 22)}<span>${label}</span>${badge}${dot}</a>`;
    }).join('') + `</nav>`;
  }

  const SUBTITLES = { predict: 'aplicar um modelo a imagens novas' };
  /** The "Mais" sheet of the phone (D1): the way out first (all projects, app settings), then the whole project list. */
  function moreSheet(opts) {
    const { nav } = visibleNav(opts.phase);
    const rows = [];
    rows.push(`<li><a href="#" class="mk-sheet-row mk-sheet-out">${icon('left', 20)}<span class="mk-sheet-label">Todos os projetos</span></a></li>`);
    rows.push(`<li><a href="#" class="mk-sheet-row mk-sheet-out">${icon('sliders', 20)}<span class="mk-sheet-label">Configurações do app</span><span class="mk-sheet-meta">idioma, tema, GPU</span></a></li>`);
    rows.push(`<li class="mk-sheet-proj"><span>${opts.project}</span></li>`);
    nav.forEach((item) => {
      if (item.group) { rows.push(`<li class="mk-sheet-group">${item.group}</li>`); return; }
      const sub = SUBTITLES[item.id] ? `<span class="mk-sheet-subt">${SUBTITLES[item.id]}</span>` : '';
      const st = item.unused ? (item.quiet ? '' : '<span class="mk-add mk-add-light">+ Adicionar</span>') : `<span class="mk-sheet-meta">${item.status || ''}</span>`;
      rows.push(`<li><a href="#" class="mk-sheet-row${item.unused ? ' is-unused' : ''} is-${item.unused ? 'unused' : (item.state || 'todo')}">${icon(item.icon, 20)}<span class="mk-sheet-label">${item.label}${sub}</span>${st}</a></li>`);
      (item.lines || []).forEach((line) => rows.push(`<li><a href="#" class="mk-sheet-row mk-sheet-sub is-${line.state}"><span class="mk-sub-dot" aria-hidden="true"></span><span class="mk-sheet-label">${line.label}</span><span class="mk-sheet-meta">${line.metric}</span></a></li>`));
    });
    rows.push('<li class="mk-sheet-sep"></li>');
    rows.push(`<li><a href="#" class="mk-sheet-row">${icon('activity', 20)}<span class="mk-sheet-label">Atividades deste projeto</span></a></li>`);
    rows.push(`<li><a href="#" class="mk-sheet-row">${icon('gear', 20)}<span class="mk-sheet-label">Configurações do projeto</span></a></li>`);
    return `<div class="mk-scrim"></div><section class="mk-sheet" role="dialog" aria-modal="true" aria-label="Mais"><div class="mk-sheet-grip" aria-hidden="true"></div><div class="mk-sheet-head"><h2>Mais</h2><button type="button" class="icon-btn" aria-label="Fechar">${icon('close', 18)}</button></div><ul class="mk-sheet-list">${rows.join('')}</ul><div class="mk-sheet-fade" aria-hidden="true"><span>${icon('chevron', 14)} role para ver mais</span></div></section>`;
  }

  /* ---------- theme ---------- */
  const params = new URLSearchParams(location.search);
  function setTheme(theme) {
    if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
    else delete document.documentElement.dataset.theme;
    document.querySelectorAll('.mk-theme-btn').forEach((b) => { b.innerHTML = icon(theme === 'dark' ? 'sun' : 'moon', 20); });
    document.querySelectorAll('iframe.mk-iframe').forEach((f) => { try { f.contentWindow.postMessage({ mkTheme: theme }, '*'); } catch (e) { /* not loaded yet */ } });
    const t = document.querySelector('.mk-toggle');
    if (t) t.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
    try { localStorage.setItem('vwb-mockup-theme', theme); } catch (e) { /* file:// may refuse */ }
  }
  function currentTheme() {
    const t = document.documentElement.dataset.theme;
    if (t) return t;
    return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  let initial = params.get('theme');
  if (!initial) { try { initial = localStorage.getItem('vwb-mockup-theme'); } catch (e) { initial = null; } }
  if (initial) document.documentElement.dataset.theme = initial;
  window.addEventListener('message', (e) => { if (e.data && e.data.mkTheme) setTheme(e.data.mkTheme); });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.mk-theme-btn, .mk-toggle');
    if (b) { e.preventDefault(); setTheme(currentTheme() === 'dark' ? 'light' : 'dark'); }
    else if (e.target.closest('a[href="#"], button') && !e.target.closest('.mk-doc-nav')) e.preventDefault();
  });

  /* ---------- the two modes ---------- */
  function renderOnly(tpl) {
    const d = tpl.dataset;
    const opts = {
      shell: d.shell || 'none', current: d.current || '', crumb: d.crumb || '', phase: d.phase || 'before',
      project: d.project || (d.phase === 'new' ? 'Rótulos de frasco' : 'Inspeção de peças'),
      collapsed: 'collapsed' in d, idle: 'idle' in d || d.phase === 'new', sheet: 'sheet' in d, queueOpen: 'queueOpen' in d, bottom: d.bottom || '',
    };
    document.body.className = (d.bodyClass || '') + (opts.collapsed ? ' side-collapsed' : '') + ' mk-only';
    const content = tpl.content.cloneNode(true);
    if (opts.shell === 'none') { document.body.appendChild(content); return; }
    const app = document.createElement('div');
    app.className = 'app';
    app.innerHTML = sidebar(opts) + `<div class="app-main">${topbar(opts)}</div>`;
    const main = app.querySelector('.app-main');
    const overlays = [];
    [...content.childNodes].forEach((n) => {
      if (n.nodeType === 1 && n.hasAttribute('data-overlay')) overlays.push(n); else main.appendChild(n);
    });
    document.body.appendChild(app);
    overlays.forEach((n) => document.body.appendChild(n));
    document.body.insertAdjacentHTML('beforeend', bottombar(opts));
    if (opts.sheet) document.body.insertAdjacentHTML('beforeend', moreSheet(opts));
    if (window.mkAfterRender) window.mkAfterRender(tpl.id);
  }

  function renderOverview(frames) {
    const doc = document.createElement('div');
    doc.className = 'mk-doc';
    const title = document.body.dataset.title || document.title;
    const lead = document.body.dataset.lead || '';
    const pages = [['index.html', 'Mapa do produto'], ['01-shell-sidebar.html', '01 Shell e sidebar'], ['02-visao-geral.html', '02 Visão geral'], ['03-inicio.html', '03 Início'], ['04-workflow.html', '04 Workflow'], ['05-atividades.html', '05 Atividades'], ['06-predizer.html', '06 Predizer'], ['07-avaliar.html', '07 Avaliar'], ['08-importar.html', '08 Importar'], ['09-configuracoes.html', '09 Configurações e lixeira']];
    const here = location.pathname.split('/').pop();
    doc.innerHTML = `<div class="mk-note" role="note"><strong>Protótipo visual — não funcional</strong><span>Mockups do redesign do VWB (dezembro de 2026) para aprovação antes do código. Proposta de trabalho, aberta a revisão.</span></div>`
      + `<nav class="mk-doc-nav" aria-label="Mockups">${pages.map(([href, label]) => `<a href="${href}"${href === here ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>`
      + `<header class="mk-doc-head"><h1>${title}</h1>${lead ? `<p>${lead}</p>` : ''}</header>`;
    const content = document.getElementById('mk-content');
    if (content) doc.appendChild(content);
    frames.forEach((tpl) => {
      const w = +tpl.dataset.w || 1440;
      const h = +tpl.dataset.h || 900;
      const block = document.createElement('section');
      block.className = 'mk-frame-block' + (w < 800 ? ' is-phone' : '');
      block.innerHTML = `<div class="mk-caption"><h2>${tpl.dataset.title || tpl.id}</h2>${tpl.dataset.desc ? `<p>${tpl.dataset.desc}</p>` : ''}<span class="mk-size">${w} × ${h} · <a href="?only=${tpl.id}" target="_blank" rel="noopener">abrir sozinho</a></span></div>`
        + `<div class="mk-iframe-box" style="--w:${w};--h:${h}"><iframe class="mk-iframe" title="${(tpl.dataset.title || tpl.id).replace(/"/g, '')}" src="?only=${tpl.id}&theme=${currentTheme()}" width="${w}" height="${h}" loading="lazy"></iframe></div>`;
      doc.appendChild(block);
    });
    // phone frames sit side by side: group consecutive phone blocks
    const blocks = [...doc.querySelectorAll('.mk-frame-block')];
    let row = null;
    blocks.forEach((b) => {
      if (b.classList.contains('is-phone')) {
        if (!row) { row = document.createElement('div'); row.className = 'mk-phone-row'; b.before(row); }
        row.appendChild(b);
      } else row = null;
    });
    document.body.appendChild(doc);
    document.body.insertAdjacentHTML('beforeend', `<button type="button" class="mk-toggle" aria-pressed="${currentTheme() === 'dark'}" aria-label="Alternar tema claro e escuro">${icon('sun', 16)}<span>Claro / escuro</span>${icon('moon', 16)}</button>`);
    const fit = () => {
      doc.querySelectorAll('.mk-iframe-box').forEach((box) => {
        const w = +getComputedStyle(box).getPropertyValue('--w');
        const avail = box.parentElement.clientWidth;
        const s = Math.min(1, avail / w);
        box.style.setProperty('--s', String(s));
      });
    };
    fit();
    addEventListener('resize', fit);
  }

  document.addEventListener('DOMContentLoaded', () => {
    const only = params.get('only');
    const frames = [...document.querySelectorAll('template.mk-frame')];
    if (only) {
      const tpl = document.getElementById(only);
      if (tpl) renderOnly(tpl);
    } else {
      renderOverview(frames);
    }
    document.querySelectorAll('[data-icon]').forEach((el) => { el.outerHTML = icon(el.dataset.icon, +el.dataset.size || 18); });
    setTheme(document.documentElement.dataset.theme || '');
  });
})();
