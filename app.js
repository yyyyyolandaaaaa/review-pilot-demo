(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const data = window.BENCHMARK_DATA;
  const isPool = data?.audience === 'curation';
  const poolGroup = { name: '待精审池', definition: '初筛建议与人工决定分开保存。请确认 Keep/Drop，并为保留的案例选择最终主 rule。' };
  const ruleFor = id => id === 'POOL' && isPool ? poolGroup : data.rules[id];
  const reviewStorageKey = isPool ? `claim-evidence-benchmark:curation:${data.pool.pool_id}` : (data?.audience === 'feedback' ? 'claim-evidence-benchmark:teacher-feedback:v1' : 'claim-evidence-benchmark:secondary-review:v1');
  let localReviews = {};
  let ownerSession = null;
  let applying = false;
  const blankReview = () => isPool ? { decision: null, note: '', primary_rule: null } : { decision: null, note: '' };
  const baselineReview = entry => isPool ? blankReview() : (entry.record.secondary_review || blankReview());
  const reviewComplete = review => review.decision === 'DROP' || (review.decision === 'KEEP' && (!isPool || review.primary_rule !== null));
  const uniqueEntries = () => data.examples.filter((entry, index, all) => all.findIndex(other => other.record.record_id === entry.record.record_id) === index);
  const sourceRulesFor = entry => [...new Set(data.examples.filter(other => other.record.record_id === entry.record.record_id).map(other => other.source_rule || data.pool.source_rule))];
  const state = { index: 0, filter: '', search: '', group: isPool ? 'POOL' : 'R01', openRule: isPool ? 'POOL' : 'R01', source: 'paper', anchor: 'claim', page: null, zoom: 100 };
  const browseRules = entry => isPool ? ['POOL'] : (entry.selection.browse_rules || [entry.selection.primary_rule]);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[x]);
  const icon = name => `<i data-lucide="${name}"></i>`;
  const current = () => data.examples[state.index];
  const anchors = () => [{ key: 'claim', label: 'Claim', value: current().record.claim_anchor }, ...current().record.evidence_anchors.map((value, i) => ({ key: `e${i}`, label: `Evidence ${i + 1}`, value }))];
  const active = () => anchors().find(a => a.key === state.anchor);
  const revealSource = () => { if (innerWidth <= 900) document.querySelector('.source').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  const icons = () => window.lucide.createIcons();
  const fail = error => { $('error').hidden = false; $('error').textContent = `Benchmark page error: ${error.message || error}`; };
  window.addEventListener('error', event => fail(event.error || new Error(event.message)));
  const visible = () => data.examples.map((entry, index) => ({ entry, index })).filter(({ entry }) => {
    if (state.filter && !browseRules(entry).includes(state.filter)) return false;
    const text = [entry.record.paper.title, entry.record.record_id, entry.record.review_anchor.quote, entry.record.claim_anchor.quote, ...entry.record.rule_tags].join(' ').toLowerCase();
    return !state.search || text.includes(state.search.toLowerCase());
  });

  function validateReview(review) {
    const keys = isPool ? 'decision,note,primary_rule' : 'decision,note';
    if (!review || typeof review !== 'object' || Object.keys(review).sort().join(',') !== keys || ![null, 'KEEP', 'DROP'].includes(review.decision) || typeof review.note !== 'string') throw new Error('Invalid human review fields.');
    if (isPool && review.primary_rule !== null && !Object.hasOwn(data.rules, review.primary_rule)) throw new Error('Unknown human primary rule.');
  }

  function reviewFor(entry) {
    const local = localReviews[entry.record.record_id];
    if (local) {
      if (local.source_record_sha256 !== entry.source_record_sha256) throw new Error(`Source changed since secondary review: ${entry.record.record_id}`);
      validateReview(local.secondary_review);
      return local.secondary_review;
    }
    const value = baselineReview(entry);
    validateReview(value);
    return value;
  }

  function updateReviewControls() {
    const review = reviewFor(current());
    document.querySelectorAll('[data-review-decision]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.reviewDecision === review.decision)));
    if ($('secondaryNote') && $('secondaryNote') !== document.activeElement) $('secondaryNote').value = review.note;
    const baseline = baselineReview(current());
    const changed = JSON.stringify(review) !== JSON.stringify(baseline);
    if ($('reviewStatus')) $('reviewStatus').textContent = isPool ? (review.decision === 'KEEP' && review.primary_rule === null ? '已选 KEEP，请确认主 rule' : (changed ? '已存浏览器，尚未合并' : '未审核')) : (changed ? 'Saved in browser' : (review.decision ? 'Applied to final' : 'Unreviewed'));
    if (isPool && $('humanPrimaryRule')) {
      $('humanPrimaryRule').value = review.primary_rule || '';
      $('humanRuleDefinition').textContent = review.primary_rule ? data.rules[review.primary_rule].definition : '尚未选择；KEEP 案例需确认主 rule。可以选择任意 R01–R20。';
    }
    const progressEntries = isPool ? uniqueEntries() : data.examples;
    $('reviewProgress').textContent = `Reviewed ${progressEntries.filter(entry => reviewComplete(reviewFor(entry))).length} / ${progressEntries.length}`;
  }

  function saveReview(review) {
    validateReview(review);
    const entry = current();
    const updated = { ...localReviews, [entry.record.record_id]: { source_record_sha256: entry.source_record_sha256, secondary_review: review } };
    localStorage.setItem(reviewStorageKey, JSON.stringify(updated));
    localReviews = updated;
    updateReviewControls();
  }

  function reviewRows(changedOnly = false) {
    return (isPool ? uniqueEntries() : data.examples).map(entry => {
      const review = reviewFor(entry);
      if (isPool) return { record_id: entry.record.record_id, source_record_id: entry.record.source_record_id, paper_forum: entry.record.paper_forum, source_record_sha256: entry.source_record_sha256, pool_id: data.pool.pool_id, source_rules: sourceRulesFor(entry), human_review: review };
      if (changedOnly) {
        if (JSON.stringify(review) === JSON.stringify(entry.record.secondary_review || blankReview())) return null;
      } else if (review.decision === null && !review.note) return null;
      return { record_id: entry.record.record_id, source_record_id: entry.record.source_record_id, paper_forum: entry.record.paper_forum, source_record_sha256: entry.source_record_sha256, secondary_review: review };
    }).filter(Boolean);
  }

  function exportReviews() {
    const rows = reviewRows();
    const url = URL.createObjectURL(new Blob([rows.map(row => JSON.stringify(row)).join('\n') + (rows.length ? '\n' : '')], { type: 'application/x-ndjson;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = isPool ? `curation_decisions_${data.pool.pool_id}.jsonl` : (data.audience === 'feedback' ? 'benchmark_feedback.jsonl' : 'secondary_reviews.jsonl'); link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function syncMessage(text, bad = false) {
    $('syncStatus').hidden = false;
    $('syncStatus').textContent = text;
    $('syncStatus').classList.toggle('sync-error', bad);
  }

  async function connectOwnerSession() {
    if (data.audience === 'feedback' || location.protocol !== 'http:' || location.hostname !== '127.0.0.1') return;
    try {
      const response = await fetch('/__review/session', { cache: 'no-store' });
      if (!response.ok) throw new Error('Local review service unavailable. Export is still available.');
      const session = await response.json();
      if (session.mode !== 'local-owner' || typeof session.token !== 'string') throw new Error('Invalid local review session.');
      ownerSession = session;
      $('exportReviews').title = 'Apply secondary reviews to final';
      $('exportReviews').setAttribute('aria-label', 'Apply secondary reviews to final');
      $('exportReviews').innerHTML = icon('save'); icons();
      syncMessage('Local final connected');
    } catch (error) { syncMessage(error.message, true); }
  }

  async function applyToFinal() {
    if (applying) return;
    const rows = reviewRows(true);
    if (!rows.length) { syncMessage('No unapplied changes'); return; }
    const baseReviews = Object.fromEntries(rows.map(row => {
      const entry = data.examples.find(e => e.record.record_id === row.record_id);
      return [row.record_id, entry.record.secondary_review || blankReview()];
    }));
    applying = true;
    document.querySelector('.workspace').inert = true;
    $('exportReviews').disabled = true;
    document.body.classList.add('applying-reviews');
    syncMessage('Applying to final…');
    try {
      const response = await fetch('/__review/apply', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Review-Token': ownerSession.token },
        body: JSON.stringify({ reviews: rows, base_reviews: baseReviews })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || `Local apply failed (${response.status})`);
      const oldId = current()?.record.record_id;
      const updated = { ...localReviews };
      for (const row of rows) delete updated[row.record_id];
      Object.assign(data, payload.data);
      localReviews = updated;
      localStorage.setItem(reviewStorageKey, JSON.stringify(updated));
      const index = data.examples.findIndex(entry => entry.record.record_id === oldId);
      if (data.examples.length) choose(index < 0 ? 0 : index);
      else { renderEmptyRule(state.group); $('reviewProgress').textContent = 'Reviewed 0 / 0'; }
      syncMessage(`Applied ${payload.result.new_events} review changes · final ${payload.result.after} cases`);
    } catch (error) { syncMessage(`Not applied: ${error.message}`, true); }
    finally {
      applying = false; $('exportReviews').disabled = false;
      document.querySelector('.workspace').inert = false;
      document.body.classList.remove('applying-reviews');
    }
  }

  async function importReviews(file) {
    const rows = (await file.text()).split(/\r?\n/).filter(line => line.trim()).map(line => JSON.parse(line));
    const updated = { ...localReviews }, seen = new Set();
    for (const row of rows) {
      const entry = data.examples.find(entry => entry.record.record_id === row.record_id);
      if (!entry || seen.has(row.record_id)) throw new Error(`Unknown or duplicate review record: ${row.record_id}`);
      const expectedKeys = isPool ? 'human_review,paper_forum,pool_id,record_id,source_record_id,source_record_sha256,source_rules' : 'paper_forum,record_id,secondary_review,source_record_id,source_record_sha256';
      if (Object.keys(row).sort().join(',') !== expectedKeys) throw new Error('Unexpected review import fields.');
      if (isPool && (row.pool_id !== data.pool.pool_id || JSON.stringify(row.source_rules) !== JSON.stringify(sourceRulesFor(entry)))) throw new Error('This export belongs to a different review pool.');
      if (row.source_record_id !== entry.record.source_record_id || row.paper_forum !== entry.record.paper_forum || row.source_record_sha256 !== entry.source_record_sha256) throw new Error(`Source/provenance changed: ${row.record_id}`);
      const review = isPool ? row.human_review : row.secondary_review;
      validateReview(review);
      seen.add(row.record_id);
      updated[row.record_id] = { source_record_sha256: row.source_record_sha256, secondary_review: review };
    }
    localStorage.setItem(reviewStorageKey, JSON.stringify(updated));
    localReviews = updated;
    updateReviewControls();
  }

  function renderList() {
    const items = visible();
    const scroll = $('caseList').scrollTop;
    $('resultCount').textContent = isPool ? `${items.length} 个条目` : `${items.length} cases`;
    const groupIds = (isPool ? ['POOL'] : Object.keys(data.rules)).filter(id => !state.filter || id === state.filter).sort();
    $('caseList').innerHTML = groupIds.map(id => {
      const members = items.filter(x => browseRules(x.entry).includes(id));
      const expanded = state.openRule === id;
      const emptyText = data.examples.some(x => browseRules(x).includes(id)) ? 'No matching examples.' : 'No cases yet.';
      return `<section class="rule-group"><button class="rule-toggle" data-rule="${id}" aria-expanded="${expanded}" aria-controls="group-${id}"><span class="rule-heading"><span>${isPool ? '待精审' : id}</span><span class="rule-count">${members.length} ${members.length === 1 ? 'case' : 'cases'}</span>${icon(expanded ? 'chevron-down' : 'chevron-right')}</span><span class="rule-description">${esc(ruleFor(id).name.replaceAll('_', ' '))}</span></button><div class="rule-members" id="group-${id}" ${expanded ? '' : 'hidden'}>${members.length ? members.map(({ entry, index }) => `<button class="case ${index === state.index && id === state.group ? 'active' : ''}" data-case="${index}" data-group="${id}" aria-current="${index === state.index && id === state.group ? 'true' : 'false'}">${isPool ? `<span class="row">${index + 1} · ${esc(entry.source_rule || data.pool.source_rule)}${entry.related_entries?.length ? ` · 同第 ${entry.related_entries.join('/')} 条` : ''}</span>` : ''}<span class="name">${esc(entry.record.paper.title)}</span><span class="case-quote">${esc(isPool && entry.reading_guide ? entry.reading_guide.check : entry.record.review_anchor.quote)}</span></button>`).join('') : `<p class="empty">${emptyText}</p>`}</div></section>`;
    }).join('');
    $('caseList').scrollTop = scroll;
    const navigation = items.filter(x => browseRules(x.entry).includes(state.group));
    const at = navigation.findIndex(x => x.index === state.index);
    $('position').textContent = at < 0 ? `${state.group} · 0 cases` : `${isPool ? current().source_rule || data.pool.source_rule : state.group} · ${at + 1} / ${navigation.length}`;
    $('previous').disabled = at <= 0;
    $('next').disabled = at < 0 || at === navigation.length - 1;
    icons();
  }

  function anchorHtml(anchor, key, label) {
    const evidence = key !== 'claim';
    return `<article class="anchor ${evidence ? 'evidence' : ''} ${state.source === 'paper' && state.anchor === key ? 'selected' : ''}" data-anchor-block="${key}">
      ${evidence ? `<div class="origin">${label} · ${esc(anchor.evidence_origin)}</div>` : ''}
      <blockquote class="quote">${esc(anchor.quote)}</blockquote>
      <div class="anchor-meta"><span>p. ${anchor.page}</span><span class="section">${esc(anchor.section || '')}</span><button class="source-button" data-anchor="${key}">${icon('scan-line')} View in paper</button></div>
      <details class="context-toggle"><summary>Surrounding context</summary><p>${esc(anchor.prefix)}<strong>${esc(anchor.quote)}</strong>${esc(anchor.suffix)}</p></details>
    </article>`;
  }

  function readingHelp(entry, key) {
    if (!isPool || !entry.reading_guide) return '';
    const labels = { reviewer: '审稿人大意', claim: '作者这句的大意', evidence: '证据读法', check: '对照重点' };
    return `<p class="reading-help"><strong>中文辅助 · ${labels[key]}（非原文）</strong><br>${esc(entry.reading_guide[key])}</p>`;
  }

  function renderRecord() {
    const entry = current(), record = entry.record, primary = data.rules[entry.selection.primary_rule];
    const others = record.rule_tags.filter(x => x !== entry.selection.primary_rule);
    $('record').innerHTML = `
      <h2 class="paper-title">${esc(record.paper.title)}</h2>
      <div class="metadata">${record.paper.submission_number ? `Submission ${record.paper.submission_number} · ` : ''}${esc(record.paper.venue)}<br><a href="${esc(entry.review_url)}" target="_blank" rel="noopener noreferrer">OpenReview ${esc(record.paper_forum)} ${icon('arrow-up-right')}</a></div>
      ${isPool ? `<div class="primary-rule"><div class="label">待精审 · ${esc(entry.source_rule || data.pool.source_rule)} 来源组</div><p>按 rule 顺序保留条目；来源组不等于最终主 rule。</p>${entry.related_entries?.length ? `<p>与第 ${entry.related_entries.join('、')} 条为同一记录，人工决定共用，条目仍保留。</p>` : ''}${entry.appeared_in_prior_round ? '<p>此前在 R01 轮次出现过，本 rule 下仍保留供核对。</p>' : ''}${record.secondary_review?.decision ? `<p>原有二审：${esc(record.secondary_review.decision)}（仅供参考，未自动填入本池决定）。</p>` : ''}</div><details class="secondary-rules"><summary>原始 rule tags（仅供参考）</summary>${record.rule_tags.map(id => `<p><strong>${id} · ${esc(data.rules[id].name)}</strong><br>${esc(data.rules[id].definition)}</p>`).join('')}</details>` : `<div class="primary-rule"><div class="label">${entry.selection.primary_rule} · PRIMARY RULE</div><div class="rule-name">${esc(primary.name)}</div><p>${esc(primary.definition)}</p></div><div class="secondary-rules">Original rule tags: ${record.rule_tags.map(esc).join(', ')}${others.length ? `<details><summary>Additional rule definitions</summary>${others.map(id => `<p><strong>${id} · ${esc(data.rules[id].name)}</strong><br>${esc(data.rules[id].definition)}</p>`).join('')}</details>` : ''}</div>`}
      <section class="record-section"><div class="section-heading">${icon('message-square-quote')}<h2>Reviewer comment</h2><span class="spacer"></span><button class="source-button" id="viewReview">${icon('panel-right-open')} Full review field</button></div><blockquote class="quote review-quote">${esc(record.review_anchor.quote)}</blockquote><div class="anchor-meta">${esc(record.review_anchor.review_field)} · ${esc(record.review_anchor.review_id)}</div>${readingHelp(entry, 'reviewer')}</section>
      <section class="record-section"><div class="section-heading">${icon('text-quote')}<h2>Paper claim</h2></div>${anchorHtml(record.claim_anchor, 'claim', 'Claim')}${readingHelp(entry, 'claim')}</section>
      <section class="record-section"><div class="section-heading">${icon('files')}<h2>Paper evidence</h2><span class="count">${record.evidence_anchors.length} anchors</span></div>${record.evidence_anchors.map((a, i) => anchorHtml(a, `e${i}`, `Evidence ${i + 1}`)).join('')}${readingHelp(entry, 'evidence')}${readingHelp(entry, 'check')}</section>
      ${isPool ? `<details class="record-section screening-note"><summary>查看初筛建议（不是人工最终决定）</summary><p>建议：${esc(entry.preliminary.decision)} · 主 rule：${esc(entry.preliminary.primary_rule || '待定')}</p><p>${esc(entry.preliminary.reason)}</p><p>${esc(entry.preliminary.rule_reason)}</p></details>` : ''}
      <section class="record-section secondary-review"><div class="section-heading">${icon('clipboard-check')}<h2>${isPool ? '人工精审' : 'Second review'}</h2><span class="spacer"></span><span id="reviewStatus"></span></div><div class="review-decisions" role="group" aria-label="Secondary review decision"><button data-review-decision="KEEP" aria-pressed="false">${icon('check')} Keep</button><button data-review-decision="DROP" aria-pressed="false">${icon('x')} Drop</button><button id="clearReview" class="icon" title="Clear this secondary review" aria-label="Clear this secondary review">${icon('undo-2')}</button></div>${isPool ? `<label class="review-note-label" for="humanPrimaryRule">最终主 rule</label><select id="humanPrimaryRule" class="human-rule-select"><option value="">未确定</option>${Object.keys(data.rules).sort().map(id => `<option value="${id}">${id} — ${esc(data.rules[id].name)}</option>`).join('')}</select><p id="humanRuleDefinition" class="human-rule-definition"></p>` : ''}<label class="review-note-label" for="secondaryNote">Optional note</label><textarea id="secondaryNote" rows="3"></textarea></section>
      <footer>${esc(record.record_id)}<br>${esc(record.batch_id)} / ${record.index} · ${esc(record.grounding_status)}${record.multimodal_required ? ' · Multimodal' : ''}</footer>`;
    if (isPool) {
      // Preserve source characters even when HTML parsing would discard NULs in extracted math.
      $('record').querySelector('.review-quote').textContent = record.review_anchor.quote;
      for (const item of anchors()) {
        const block = $('record').querySelector(`[data-anchor-block="${item.key}"]`);
        block.querySelector('.quote').textContent = item.value.quote;
        const strong = document.createElement('strong'); strong.textContent = item.value.quote;
        block.querySelector('.context-toggle p').replaceChildren(document.createTextNode(item.value.prefix || ''), strong, document.createTextNode(item.value.suffix || ''));
      }
    }
    updateReviewControls();
    icons();
  }

  function updateAnchorSelection() {
    document.querySelectorAll('[data-anchor-block]').forEach(el => el.classList.toggle('selected', state.source === 'paper' && el.dataset.anchorBlock === state.anchor));
  }

  function renderSource() {
    const entry = current(), record = entry.record;
    const paper = state.source === 'paper';
    $('paperTab').setAttribute('aria-selected', String(paper));
    $('reviewTab').setAttribute('aria-selected', String(!paper));
    $('paperTools').hidden = !paper;
    $('paperViewport').hidden = !paper;
    $('reviewContext').hidden = paper;
    $('sourceCaption').classList.remove('error-note');
    const link = $('sourceExternal');
    link.href = paper ? `${entry.pdf_url}#page=${state.page || record.claim_anchor.page}` : entry.review_url;
    link.title = paper ? 'Open original PDF at this page' : 'Open review on OpenReview';
    link.setAttribute('aria-label', link.title);
    if (!paper) {
      $('sourceCaption').textContent = `${record.review_anchor.review_field} · ${record.review_anchor.review_id}`;
      const text = record.review_anchor.source_span, quote = record.review_anchor.quote, pos = text.indexOf(quote);
      if (pos < 0) throw new Error('Reviewer quote is absent from its source field.');
      $('reviewContext').innerHTML = `${esc(text.slice(0, pos))}<mark>${esc(quote)}</mark>${esc(text.slice(pos + quote.length))}`;
      requestAnimationFrame(() => {
        const mark = $('reviewContext').querySelector('mark');
        $('reviewContext').scrollTop = Math.max(0, mark.offsetTop - $('reviewContext').offsetTop - 90);
      });
      updateAnchorSelection();
      return;
    }
    const anchor = active(), number = state.page || anchor.value.page;
    state.page = number;
    const page = data.pages[`${record.paper_forum}:${number}`];
    if (!page) throw new Error('The selected source page is missing.');
    const available = [...new Set(anchors().map(x => x.value.page))].sort((a, b) => a - b);
    $('pageSelect').innerHTML = available.map(n => `<option value="${n}" ${n === number ? 'selected' : ''}>Page ${n} / ${page.total_pages}${n === record.claim_anchor.page ? ' · claim' : ''}</option>`).join('');
    $('pageImage').src = page.image;
    $('pageImage').alt = `${record.paper.title}, original PDF page ${number}`;
    $('pageCanvas').style.width = `${state.zoom}%`;
    $('zoomLabel').textContent = `${state.zoom}%`;
    $('zoomOut').disabled = state.zoom <= 75;
    $('zoomIn').disabled = state.zoom >= 200;
    const pdf = anchor.value.render_anchors?.pdf || {};
    const quads = number === anchor.value.page ? (pdf.quad_points || []) : [];
    const evidence = anchor.key !== 'claim';
    $('highlights').innerHTML = quads.map(q => {
      const xs = [q[0], q[2], q[4], q[6]], ys = [q[1], q[3], q[5], q[7]];
      const left = Math.min(...xs), top = Math.min(...ys), w = Math.max(...xs) - left, h = Math.max(...ys) - top;
      return `<span class="highlight ${evidence ? 'evidence' : ''}" style="left:${100 * left / page.width}%;top:${100 * top / page.height}%;width:${100 * w / page.width}%;height:${100 * h / page.height}%"></span>`;
    }).join('');
    const location = number === anchor.value.page ? `${anchor.label} · ${anchor.value.section || ''}` : `Paper page ${number}`;
    $('sourceCaption').innerHTML = `${quads.length ? `<span class="legend ${evidence ? 'evidence' : ''}"></span>` : ''}${esc(location)}${!quads.length && number === anchor.value.page ? ' · Highlight unavailable; exact quote is shown alongside.' : ''}`;
    updateAnchorSelection();
    if (quads.length) {
      const topFraction = Math.min(...quads.map(q => Math.min(q[1], q[3], q[5], q[7]))) / page.height;
      const scrollToAnchor = () => {
        requestAnimationFrame(() => { $('paperViewport').scrollTop = Math.max(0, topFraction * $('pageImage').clientHeight - 100); });
      };
      if ($('pageImage').complete) scrollToAnchor();
      else $('pageImage').onload = scrollToAnchor;
    } else $('paperViewport').scrollTop = 0;
  }

  function choose(index, group) {
    document.querySelector('.source').hidden = false;
    state.index = index;
    state.group = group || (browseRules(current()).includes(state.group) ? state.group : browseRules(current())[0]);
    state.openRule = state.group;
    state.source = 'paper'; state.anchor = 'claim'; state.page = null; state.zoom = 100;
    history.replaceState(null, '', `#${encodeURIComponent(isPool ? current().selection.review_entry_id : current().record.record_id)}`);
    renderList(); renderRecord(); renderSource();
    $('record').scrollTop = 0;
  }

  function navigate(delta) {
    const items = visible().filter(x => browseRules(x.entry).includes(state.group)), position = items.findIndex(x => x.index === state.index);
    if (position + delta >= 0 && position + delta < items.length) choose(items[position + delta].index, state.group);
  }

  function filterChanged() {
    const list = visible();
    if (list.length) choose(list.some(x => x.index === state.index) ? state.index : list[0].index, state.filter || undefined);
    else renderEmptyRule(state.filter || state.group);
  }

  function renderEmptyRule(id) {
    state.group = id;
    state.openRule = id;
    renderList();
    const rule = ruleFor(id);
    const text = data.examples.some(x => browseRules(x).includes(id)) ? 'No matching examples.' : 'No cases yet.';
    $('record').innerHTML = `<div class="primary-rule"><div class="label">${esc(id)}</div><div class="rule-name">${esc(rule.name)}</div><p>${esc(rule.definition)}</p></div><p class="empty">${text}</p>`;
    document.querySelector('.source').hidden = true;
  }

  try {
    if (!data || !Array.isArray(data.examples)) throw new Error('Demo data is missing. Rebuild data.js.');
    if ($('curationPoolLink')) $('curationPoolLink').hidden = isPool || data.audience !== 'owner';
    localReviews = JSON.parse(localStorage.getItem(reviewStorageKey) || '{}');
    if (!localReviews || Array.isArray(localReviews) || typeof localReviews !== 'object') throw new Error('Invalid saved secondary review storage.');
    if (isPool) {
      $('ruleFilter').innerHTML = '<option value="">全部待精审案例</option>';
      document.querySelector('.filter-heading h2').textContent = `待精审 · ${data.pool.source_rule}`;
      $('exportReviews').title = 'Export curation decisions JSONL';
      $('exportReviews').setAttribute('aria-label', 'Export curation decisions');
    } else $('ruleFilter').innerHTML += Object.keys(data.rules).sort().map(id => `<option value="${id}">${id} · ${esc(data.rules[id].name)}</option>`).join('');
    $('caseList').addEventListener('click', event => {
      const group = event.target.closest('[data-rule]');
      if (group) {
        const id = group.dataset.rule;
        if (state.openRule === id) { state.openRule = null; renderList(); }
        else { const first = visible().find(x => browseRules(x.entry).includes(id)); if (first) choose(first.index, id); else renderEmptyRule(id); }
        return;
      }
      const button = event.target.closest('[data-case]'); if (button) choose(Number(button.dataset.case), button.dataset.group);
    });
    $('record').addEventListener('click', event => {
      const decisionButton = event.target.closest('[data-review-decision]');
      if (decisionButton) { saveReview({ ...reviewFor(current()), decision: decisionButton.dataset.reviewDecision }); return; }
      if (event.target.closest('#clearReview')) { saveReview(blankReview()); return; }
      if (event.target.closest('#viewReview')) { state.source = 'review'; renderSource(); revealSource(); return; }
      const button = event.target.closest('[data-anchor]');
      if (button) { state.source = 'paper'; state.anchor = button.dataset.anchor; state.page = active().value.page; state.zoom = 100; renderSource(); revealSource(); }
    });
    $('record').addEventListener('input', event => { if (event.target.id === 'secondaryNote') saveReview({ ...reviewFor(current()), note: event.target.value }); });
    $('record').addEventListener('change', event => { if (isPool && event.target.id === 'humanPrimaryRule') saveReview({ ...reviewFor(current()), primary_rule: event.target.value || null }); });
    $('exportReviews').onclick = () => { try { if (ownerSession) applyToFinal(); else exportReviews(); } catch (error) { fail(error); } };
    $('importReviews').onclick = () => $('reviewImportFile').click();
    $('reviewImportFile').onchange = async event => {
      try { if (event.target.files[0]) await importReviews(event.target.files[0]); }
      catch (error) { fail(error); }
      finally { event.target.value = ''; }
    };
    $('search').addEventListener('input', event => {
      state.search = event.target.value; filterChanged();
    });
    $('ruleFilter').addEventListener('change', event => { state.filter = event.target.value; filterChanged(); });
    $('previous').onclick = () => navigate(-1); $('next').onclick = () => navigate(1);
    $('paperTab').onclick = () => { state.source = 'paper'; renderSource(); };
    $('reviewTab').onclick = () => { state.source = 'review'; renderSource(); };
    $('pageSelect').onchange = event => {
      state.page = Number(event.target.value);
      const anchor = anchors().find(x => x.value.page === state.page);
      if (anchor) state.anchor = anchor.key;
      renderSource();
    };
    $('zoomIn').onclick = () => { state.zoom = Math.min(200, state.zoom + 25); renderSource(); };
    $('zoomOut').onclick = () => { state.zoom = Math.max(75, state.zoom - 25); renderSource(); };
    $('pageImage').onerror = () => fail(new Error(`Could not load source image ${$('pageImage').getAttribute('src')}`));
    document.addEventListener('keydown', event => {
      if (applying) return;
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(event.target.tagName)) return;
      if (event.key === 'ArrowRight') { event.preventDefault(); navigate(1); }
      if (event.key === 'ArrowLeft') { event.preventDefault(); navigate(-1); }
    });
    const requested = decodeURIComponent(location.hash.slice(1));
    const initial = data.examples.findIndex(x => (isPool ? x.selection.review_entry_id : x.record.record_id) === requested);
    if (data.examples.length) choose(initial < 0 ? 0 : initial);
    else { renderEmptyRule(state.group); $('reviewProgress').textContent = 'Reviewed 0 / 0'; }
    // Offline export/import is the active workflow; do not connect to a local writer.
  } catch (error) { fail(error); }
})();
