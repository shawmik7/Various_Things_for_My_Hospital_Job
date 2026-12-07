// ==UserScript==
// @name         Discount Calculator (Discriptive Remark)
// @author       Sohanur Rahman Shawmik
// @namespace    https://github.com/shawmik7/
// @version      7.2
// @description  Calculates the discounts and automatically puts that in the discount field, in the web app of Comfort Diagnostic Centre Pvt. Ltd. Also adds the small changes (like 5 taka) to the discount to make the payable rounded to the previous 10. Puts a descriptive remark text. Shows a per-test breakdown where the discount can be changed per group or per test. Everything that can change after a software update (fields, rules, buttons, remark text) is in Settings (⚙).
// @match        http://115.127.77.187:8080/*
// @match        http://192.168.1.1:8080/*
// @match        http://115.127.77.188:8080/*
// @match        http://115.127.77.188:8080/cict/r/comfortict/f1081081161/opd-billing?session=10362610817972
//
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @updateURL    https://raw.githubusercontent.com/shawmik7/Various_Things_for_My_Hospital_Job/main/discount_calculator(discriptive_remark).user.js
// @downloadURL  https://raw.githubusercontent.com/shawmik7/Various_Things_for_My_Hospital_Job/main/discount_calculator(discriptive_remark).user.js
// ==/UserScript==

(function () {
    'use strict';

    /* =====================================================================
     *  SETTINGS (DEFAULTS)
     *
     *  Everything that may need changing after a software update is here.
     *  You can change all of it WITHOUT editing code: click ⚙ on the panel
     *  (or Tampermonkey icon → "Discount Calculator settings"). What you save
     *  there is kept on that computer and overrides these defaults.
     *  Settings you never changed keep following these defaults.
     * ===================================================================== */
    const DEFAULT_SETTINGS = {
        // Show the panel only on pages whose address contains this text.
        // Blank = every page the script runs on (see @match above).
        pageAddressContains: '',

        // Where things are on the receipt page, as CSS selectors.
        // Easiest way to set these: Settings → "Pick" → click the field on the page.
        fields: {
            discount: '#P423_LUMSUM',          // the discount amount box
            remark: '#P423_INV_REMARK',        // the remark box
            testName: 'input[name="f04"]',     // matches the test name in EVERY row of the test table
            testRow: 'tr',                     // the row that holds one test (found upwards from the name)
            testPrice: '[id^="f07_"]'          // the price, looked for inside that row
        },

        // What to tell the page after the discount box is filled
        // (the remark box gets the same, except the Enter key).
        events: { input: false, change: true, enterKey: true, blur: false },

        // Highest discount % the main buttons / Custom box may give a test whose name
        // contains "match" (not case-sensitive). 0 = no discount ("No Discount Tests").
        // If a name matches several rules, the lowest cap wins.
        rules: [
            { match: 'vacuette', cap: 0 },
            { match: 'cbc', cap: 0 },
            { match: 'dengue', cap: 0 },
            { match: 'bone merrow', cap: 0 },
            { match: 'bronchoscopy', cap: 0 },
            { match: 'colposcopy', cap: 0 },
            { match: 'pap-smear c. c', cap: 0 },
            { match: 'cervical smear c.c', cap: 0 },
            { match: 'volt smear c c', cap: 0 },
            { match: 'h.v.s. for c/c', cap: 0 },
            { match: 'collection charge for nipple swap', cap: 0 },
            { match: 'urgent charge', cap: 0 },
            { match: 'x-ray', cap: 50 },
            { match: 'usg', cap: 50 },
            { match: 'echo', cap: 50 },
            { match: 'e.e.g', cap: 12 },
            { match: 'eeg', cap: 12 },
            { match: 'urodynamics study', cap: 5.55 },
            { match: 'uroflowmetry', cap: 20 }
        ],

        // Tests whose name contains one of these are imaging tests,
        // and get at most imagingCap % from the main buttons / Custom box.
        imagingKeywords: ['x-ray', 'usg', 'echo', 'e.c.g', 'e.e.g', 'eeg', 'trans vaginal scan'],
        imagingCap: 20,

        // Tests whose name contains one of these show their discount in Taka instead of %
        // (in the breakdown and in the remark, e.g. "ECHO 600 TK"). The amount is still
        // worked out from the main % with the usual caps; in the breakdown you type Taka.
        takaTests: ['eeg', 'urodynamics study'],

        // Main panel
        quickButtons: [20, 25, 30, 40],
        customDefault: 20,
        // Where the panel sits when a page opens: distance (px) from the screen's right and bottom edges.
        // Easiest way to set it: drag the panel there, then Settings → "Use current panel position".
        panelPosition: { right: 7, bottom: 7 },

        // The payable is always rounded DOWN to a multiple of this (0 = no rounding).
        roundTo: 10,

        // Remark text
        remark: {
            doctor: 'DISCOUNT BY DR',
            corporate: 'CORPORATE DISCOUNT',
            corporateFrom: 50,       // any test at this % or more makes it a corporate discount
            imaging: 'IMAGING',
            without: 'WITHOUT',
            taka: 'TK'               // after a Taka amount, e.g. "ECHO 600 TK"
        }
    };

    // Note: all caps apply ONLY to the % from the main buttons / Custom box.
    // A % set in the breakdown (a group's "All" box or one test's box) is used as set.

    /* ===================================================================== */

    // ================= SETTINGS STORAGE =================
    const STORE_KEY = 'discountCalculator.settings';
    const SCRIPT_VERSION = '7.2';   // shown in Settings when Tampermonkey's own info is not available
    const hasGM = typeof GM_getValue === 'function' && typeof GM_setValue === 'function';

    const clone = o => JSON.parse(JSON.stringify(o));
    const isPlain = v => v !== null && typeof v === 'object' && !Array.isArray(v);

    // Saved values over defaults (objects merged key by key, lists replaced whole).
    function merge(def, saved) {
        if (isPlain(def)) {
            const out = {};
            for (const k of Object.keys(def)) out[k] = merge(def[k], isPlain(saved) ? saved[k] : undefined);
            return out;
        }
        if (saved === undefined || saved === null) return clone(def);
        if (Array.isArray(def) !== Array.isArray(saved) || typeof def !== typeof saved) return clone(def);
        return clone(saved);
    }

    // Only what differs from the defaults is saved.
    function diff(def, cur) {
        if (isPlain(def) && isPlain(cur)) {
            const out = {};
            for (const k of Object.keys(def)) {
                const d = diff(def[k], cur[k]);
                if (d !== undefined) out[k] = d;
            }
            return Object.keys(out).length ? out : undefined;
        }
        return JSON.stringify(def) === JSON.stringify(cur) ? undefined : clone(cur);
    }

    function loadSettings() {
        let saved = null;
        try {
            const raw = hasGM ? GM_getValue(STORE_KEY, null) : localStorage.getItem(STORE_KEY);
            saved = raw ? JSON.parse(raw) : null;
        } catch (e) { saved = null; }
        return merge(DEFAULT_SETTINGS, saved || {});
    }

    function saveSettings(s) {
        const d = diff(DEFAULT_SETTINGS, s);
        const raw = d ? JSON.stringify(d) : '';
        if (hasGM) GM_setValue(STORE_KEY, raw);
        else if (raw) localStorage.setItem(STORE_KEY, raw);
        else localStorage.removeItem(STORE_KEY);
    }

    let settings = loadSettings();

    // ================= STATE =================
    let basePercent = null;                               // % from the main buttons / Custom box
    const groupPercent = { normal: null, imaging: null, none: null }; // % set at the top of a group
    const itemPercent = new Map();                        // test key -> % set on one test
    let appliedSignature = null;                          // tests as they were when last applied
    let lastSeenSignature = null;                         // tests as last seen by the bill watcher
    let breakdownOpen = false;
    let panelCollapsed = false;
    let dragX = 0, dragY = 0;                             // panel position (kept when rebuilt)

    // ================= HELPERS =================
    const clampPct = v => Math.min(100, Math.max(0, v));
    const round2 = v => Math.round(v * 100) / 100;
    const fmt = v => {
        const r = round2(v);
        return Number.isInteger(r) ? String(r) : r.toFixed(2);
    };

    function el(tag, attrs = {}, ...children) {
        const e = document.createElement(tag);
        for (const [k, v] of Object.entries(attrs)) {
            if (v === undefined || v === null || v === false) continue;
            if (k === 'style') Object.assign(e.style, v);
            else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
            else e.setAttribute(k, v === true ? '' : v);
        }
        children.flat().forEach(c => {
            if (c !== null && c !== undefined && c !== false) e.append(c instanceof Node ? c : String(c));
        });
        return e;
    }

    const OUR_UI = '#floating-discount-panel, #dc-settings, #dc-picker';
    const isOurUI = node => !!(node && node.closest && node.closest(OUR_UI));

    // querySelector helpers that never throw on a mistyped selector
    function qAll(sel, root = document) {
        if (!sel) return [];
        try { return [...root.querySelectorAll(sel)].filter(n => !isOurUI(n)); } catch (e) { return []; }
    }
    function q(sel, root = document) { return qAll(sel, root)[0] || null; }
    function closestOf(node, sel) {
        if (!node || !sel) return null;
        try { return node.closest(sel); } catch (e) { return null; }
    }
    function selectorIsValid(sel) {
        try { document.querySelector(sel); return true; } catch (e) { return false; }
    }

    const getField = key => q(settings.fields[key]);

    // Text of an input / select / cell
    function readText(node) {
        if (!node) return '';
        if (node.matches('input, textarea')) return node.value;
        if (node.matches('select')) return node.selectedOptions[0]?.text || '';
        return node.textContent;
    }

    // "1,200.00", "Tk. 500", "৳600" -> number
    function parseNumber(text) {
        const m = String(text).match(/-?\d[\d,]*(\.\d+)?/);
        return m ? parseFloat(m[0].replace(/,/g, '')) : NaN;
    }

    // ================= READ THE BILL =================
    // All rows the test-name selector finds, with their price (blank rows included).
    function readRows(fields = settings.fields) {
        const rows = [];
        const seen = new Set();
        qAll(fields.testName).forEach(nameEl => {
            const row = fields.testRow ? closestOf(nameEl, fields.testRow) : nameEl.parentElement;
            if (!row || seen.has(row)) return;
            seen.add(row);
            const priceEl = q(fields.testPrice, row);
            rows.push({
                name: readText(nameEl).trim().replace(/\s+/g, ' '),
                rate: parseNumber(readText(priceEl)),
                hasPrice: !!priceEl
            });
        });
        return rows;
    }

    function readTests() {
        const tests = [];
        const occurrences = {};
        readRows().forEach(r => {
            if (!r.name || isNaN(r.rate) || r.rate <= 0) return;

            const lower = r.name.toLowerCase();
            let ruleKey = null;
            let ruleCap = Infinity;
            settings.rules.forEach(rule => {
                const m = String(rule.match || '').trim().toLowerCase();
                if (m && lower.includes(m) && rule.cap < ruleCap) {
                    ruleKey = m;
                    ruleCap = rule.cap;
                }
            });

            const isImaging = settings.imagingKeywords.some(k => k && lower.includes(String(k).toLowerCase()));
            const group = ruleCap === 0 ? 'none' : (isImaging ? 'imaging' : 'normal');
            const takaKey = (settings.takaTests || [])
                .map(k => String(k).trim().toLowerCase())
                .find(k => k && lower.includes(k)) || null;

            // Key: the name plus which copy of it this is, so it survives rows being re-drawn.
            occurrences[lower] = (occurrences[lower] || 0) + 1;
            tests.push({ key: `${lower}#${occurrences[lower]}`, name: r.name, rate: r.rate, ruleKey, ruleCap, group, takaKey });
        });
        return tests;
    }

    const signature = tests => tests.map(t => `${t.key}=${t.rate}`).join(';');

    // ================= CALCULATE =================
    function calculate(tests) {
        let total = 0;
        let itemDiscount = 0;

        const rows = tests.map(t => {
            // A % set in the breakdown for this test or its group: used as is, no cap.
            const explicit = itemPercent.get(t.key) ?? groupPercent[t.group] ?? null;
            const requested = explicit ?? basePercent ?? 0;
            const cap = explicit !== null
                ? Infinity
                : Math.min(t.ruleCap, t.group === 'imaging' ? settings.imagingCap : Infinity);
            const percent = clampPct(Math.min(requested, cap));
            const discount = (t.rate * percent) / 100;
            total += t.rate;
            itemDiscount += discount;
            return { ...t, requested, cap, percent, discount, final: t.rate - discount };
        });

        // Payable always goes DOWN to a multiple of roundTo (the 1e-6 absorbs float noise).
        const step = settings.roundTo > 0 ? settings.roundTo : 0;
        const exact = total - itemDiscount;
        const payable = Math.max(0, step ? Math.floor((exact + 1e-6) / step) * step : round2(exact));
        const discount = round2(total - payable);

        return { rows, total, itemDiscount, rounding: discount - itemDiscount, discount, payable };
    }

    function buildRemark(rows) {
        const R = settings.remark;
        const normal = new Set();
        const imaging = new Set();
        const without = [];
        const taka = new Map();       // list entry -> Taka (tests on the "show in Taka" list)
        const allPercents = [];

        rows.forEach(r => {
            if (r.percent > 0) {
                allPercents.push(r.percent);
                if (r.takaKey) taka.set(r.takaKey, (taka.get(r.takaKey) || 0) + r.discount);
                else (r.group === 'imaging' ? imaging : normal).add(round2(r.percent));
            } else {
                without.push((r.ruleKey || r.name).toUpperCase());
            }
        });

        // Only rounding (or nothing at all): no remark.
        if (normal.size === 0 && imaging.size === 0 && taka.size === 0) return '';

        const all = [...normal, ...imaging];
        let text = (allPercents.some(p => p >= R.corporateFrom) ? R.corporate : R.doctor) + ' ';

        const sorted = s => [...s].sort((a, b) => a - b).map(p => `${p}%`).join(', ');
        const parts = [];
        if (new Set(all).size === 1) {
            parts.push(`${all[0]}%`);
        } else {
            if (normal.size) parts.push(sorted(normal));
            if (imaging.size) parts.push(`${R.imaging} ${sorted(imaging)}`);
        }
        taka.forEach((tk, k) => parts.push(`${k.toUpperCase()} ${fmt(round2(tk))} ${R.taka || 'TK'}`));
        text += `(${parts.join(', ')})`;

        if (without.length) text += ` ${R.without} ${[...new Set(without)].join(', ')}`;
        return text;
    }

    // ================= APPLY TO THE PAGE =================
    // Set a box's value in a way that also works with apps that track input themselves.
    function setFieldValue(field, value) {
        let proto = Object.getPrototypeOf(field);
        let desc = null;
        while (proto && !(desc = Object.getOwnPropertyDescriptor(proto, 'value'))) proto = Object.getPrototypeOf(proto);
        if (desc && desc.set) desc.set.call(field, value);
        else field.value = value;
    }

    function sendEvents(field, events) {
        if (events.input) field.dispatchEvent(new Event('input', { bubbles: true }));
        if (events.change) field.dispatchEvent(new Event('change', { bubbles: true }));
        if (events.enterKey) {
            field.dispatchEvent(new KeyboardEvent('keydown', {
                bubbles: true, cancelable: true, key: 'Enter', code: 'Enter', keyCode: 13, which: 13
            }));
        }
        if (events.blur) {
            field.dispatchEvent(new Event('blur'));
            field.dispatchEvent(new Event('focusout', { bubbles: true }));
        }
    }

    function apply() {
        const tests = readTests();
        const result = calculate(tests);

        const discountField = getField('discount');
        if (discountField) {
            setFieldValue(discountField, String(result.discount));
            sendEvents(discountField, settings.events);
        }

        const remarkField = getField('remark');
        if (remarkField) {
            setFieldValue(remarkField, buildRemark(result.rows));
            sendEvents(remarkField, { ...settings.events, enterKey: false });
        }

        appliedSignature = signature(tests);
        lastSeenSignature = appliedSignature;
        updateActiveButton();
        renderBreakdown(tests, result);
    }

    // Main buttons and Custom box: start fresh with one % for everything.
    function setBasePercent(p) {
        basePercent = clampPct(p);
        groupPercent.normal = null;
        groupPercent.imaging = null;
        groupPercent.none = null;
        itemPercent.clear();
        apply();
    }

    // ================= BREAKDOWN VIEW =================
    const GROUPS = [
        { id: 'normal', title: () => 'Normal Tests' },
        { id: 'imaging', title: () => `Imaging Tests (${fmt(settings.imagingCap)}% cap)` },
        { id: 'none', title: () => 'No Discount Tests' }
    ];

    const cell = { padding: '2px 3px', borderBottom: '1px solid #eee', textAlign: 'right', whiteSpace: 'nowrap' };

    // A % box with big < and > buttons on each side (5% per press, 0–100).
    // onSet(value) runs on every keystroke and every button press, with the new %
    // (or null when the box is empty).
    // With unit 'tk' it is a Taka box instead: steps of takaStep, 0 to max.
    function pctStepper(value, onSet, { title, id, big, placeholder, unit = '%', max = 100 } = {}) {
        const isTk = unit === 'tk';
        const size = isTk ? TAKA_STEP : 5;
        const clamp = v => Math.min(max, Math.max(0, round2(v)));
        const input = el('input', {
            type: 'number', min: 0, max, step: size, id, title, placeholder,
            value: value === null || value === undefined ? '' : fmt(value),
            style: {
                width: big ? '38px' : (isTk ? '32px' : '30px'), fontSize: big ? '11px' : '10px', padding: '2px 0',
                border: 'none', outline: 'none', textAlign: 'center',
                background: 'transparent', color: '#222'
            },
            oninput: e => {
                const v = parseFloat(e.target.value);
                onSet(isNaN(v) ? null : clamp(v));
            },
            // When you leave the box, show the % actually used (e.g. 150 -> 100, empty -> default).
            onblur: () => setTimeout(refreshBreakdown, 0)
        });

        const step = dir => {
            // An empty box (e.g. a group showing "-") steps from its fallback %.
            let cur = parseFloat(input.value);
            if (isNaN(cur)) cur = parseFloat(input.dataset.fallback) || 0;
            const next = clamp(dir > 0 ? Math.floor(cur / size) * size + size : Math.ceil(cur / size) * size - size);
            input.value = fmt(next);
            onSet(next);
        };

        const button = (label, dir, tip) => el('button', {
            type: 'button', class: 'dc-step', title: tip,
            style: {
                width: big ? '24px' : '20px', padding: '0', border: 'none',
                background: '#e8eef7', color: '#2b4c7e', cursor: 'pointer',
                fontSize: big ? '14px' : '13px', fontWeight: 'bold', lineHeight: '1',
                userSelect: 'none'
            },
            onmousedown: e => e.preventDefault(),   // keep focus where it is
            onclick: () => step(dir)
        }, label);

        return el('span', {
            class: 'dc-stepper',
            style: {
                display: 'inline-flex', alignItems: 'stretch', verticalAlign: 'middle',
                height: big ? '22px' : '20px', overflow: 'hidden', borderRadius: '3px',
                border: '1px solid #aab4c2', background: '#fff'
            }
        }, button('<', -1, isTk ? `${size} tk less` : '5% less'), input,
            isTk ? el('span', { style: { fontSize: '9px', color: '#2e7d32', alignSelf: 'center', paddingRight: '2px' } }, 'tk') : '',
            button('>', 1, isTk ? `${size} tk more` : '5% more'));
    }
    const TAKA_STEP = 50;   // < and > in a Taka box move by this much

    // Update a % box. The box you are typing in is left alone.
    function setStepper(stepper, value, { warn = false, title, fallback } = {}) {
        const input = stepper.querySelector('input');
        if (document.activeElement !== input) input.value = value === null ? '' : fmt(value);
        if (fallback !== undefined) input.dataset.fallback = fallback;
        if (title !== undefined) input.title = title;
        stepper.style.border = warn ? '1px solid #e67e22' : '1px solid #aab4c2';
        stepper.style.background = warn ? '#fff4e6' : '#fff';
    }

    function addStyles() {
        if (document.getElementById('dc-styles')) return;
        const style = document.createElement('style');
        style.id = 'dc-styles';
        style.textContent = `
            #floating-discount-panel input[type=number]::-webkit-inner-spin-button,
            #floating-discount-panel input[type=number]::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
            #floating-discount-panel input[type=number] { -moz-appearance: textfield; appearance: textfield; }
            #floating-discount-panel .dc-step:hover { background: #d3deef !important; }
            #floating-discount-panel .dc-step:active { background: #bccde6 !important; }
            #floating-discount-panel input::placeholder { color: #333; opacity: 1; font-weight: bold; }
            /* Small arrow on the breakdown pointing at the main panel.
               The breakdown opens on the left (default) or right of the panel, upwards (default)
               or downwards, wherever there is room. */
            #dc-breakdown-arrow {
                position: absolute; right: calc(100% + 1px); bottom: 60px; width: 0; height: 0;
                border-top: 8px solid transparent; border-bottom: 8px solid transparent;
                border-left: 8px solid #ccc; display: none;
            }
            #dc-breakdown-arrow::after {
                content: ''; position: absolute; top: -7px; left: -10px; width: 0; height: 0;
                border-top: 7px solid transparent; border-bottom: 7px solid transparent;
                border-left: 7px solid #fefefe;
            }
            #floating-discount-panel.dc-open-right #dc-breakdown-arrow {
                right: auto; left: calc(100% + 1px); border-left: none; border-right: 8px solid #ccc;
            }
            #floating-discount-panel.dc-open-right #dc-breakdown-arrow::after {
                left: 3px; border-left: none; border-right: 7px solid #fefefe;
            }
            #floating-discount-panel.dc-open-down #dc-breakdown-arrow { bottom: auto; top: 60px; }
            .dc-credits-mini a { color: inherit !important; text-decoration: none !important; }
            .dc-credits-mini a:hover { text-decoration: underline !important; }
            #dc-settings, #dc-settings * { box-sizing: border-box; }
            #dc-settings input, #dc-settings textarea, #dc-settings button { font-family: inherit; }
            #dc-settings .dc-btn { font-size: 12px; padding: 3px 10px; border: 1px solid #aab4c2; border-radius: 3px; background: #f7f9fb; color: #222; cursor: pointer; }
            #dc-settings .dc-btn:hover { background: #e8edf3; }
            #dc-settings .dc-btn.primary { background: #2b4c7e; border-color: #2b4c7e; color: #fff; }
            #dc-settings .dc-btn.primary:hover { background: #22406b; }
            #dc-settings .dc-btn.pick { background: #fff4e6; border-color: #e6a35c; color: #8a4b0f; font-weight: bold; }
        `;
        document.head.appendChild(style);
    }

    // The breakdown is built once per bill and then updated in place, so typing
    // in one of its boxes never loses focus.
    let view = null;

    function renderBreakdown(tests, result) {
        const body = document.querySelector('#discount-breakdown-body');
        if (!body || !breakdownOpen) return;
        if (!result) result = calculate(tests);
        const sig = signature(tests);
        if (!view || view.sig !== sig || !body.firstChild) buildBreakdown(body, result, sig);
        updateBreakdown(result);
    }

    function refreshBreakdown() {
        renderBreakdown(readTests());
    }

    function buildBreakdown(body, result, sig) {
        body.replaceChildren();
        view = { sig, groups: {}, rows: new Map(), totals: null, note: null };

        if (result.rows.length === 0) {
            body.append(el('div', { style: { color: '#888', padding: '6px 0' } },
                'No tests found in the bill. If there are tests, check "Test name" and "Test price" in ⚙ Settings.'));
            return;
        }

        GROUPS.forEach(g => {
            const rows = result.rows.filter(r => r.group === g.id);
            if (rows.length === 0) return;

            const groupStepper = pctStepper(null, v => {
                groupPercent[g.id] = v;
                readTests().filter(t => t.group === g.id).forEach(t => itemPercent.delete(t.key));
                apply();
            }, {
                placeholder: '-',
                title: 'Set the discount for every test in this group (no cap). Clear the box to go back to the default. Shows "-" when the tests in this group have different %.'
            });

            body.append(el('div', {
                style: {
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                    background: '#f1f5fb', padding: '3px 4px', margin: '6px 0 2px', borderRadius: '3px'
                }
            }, el('strong', {}, g.title()),
                el('span', { style: { display: 'flex', alignItems: 'center', gap: '3px' } }, 'All:', groupStepper, '%')));

            const table = el('table', { style: { width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', fontSize: '11px' } },
                el('colgroup', {},
                    el('col', {}),
                    ['50px', '84px', '50px', '50px'].map(w => el('col', { style: { width: w } }))),
                el('tr', { style: { color: '#777', fontSize: '10px' } },
                    el('th', { style: { ...cell, textAlign: 'left', fontWeight: 'normal' } }, 'Test'),
                    ['Price', '% / tk', 'Disc.', 'Final'].map(h =>
                        el('th', { style: { ...cell, fontWeight: 'normal' } }, h))));

            rows.forEach(r => {
                // Tests on the Taka list: the box is in Taka, stored as the matching %.
                const stepper = r.takaKey
                    ? pctStepper(null, v => {
                        if (v === null) itemPercent.delete(r.key);
                        else itemPercent.set(r.key, (v / r.rate) * 100);
                        apply();
                    }, { unit: 'tk', max: r.rate })
                    : pctStepper(null, v => {
                        if (v === null) itemPercent.delete(r.key);
                        else itemPercent.set(r.key, v);
                        apply();
                    });
                const discCell = el('td', { style: cell });
                const finalCell = el('td', { style: cell });
                table.append(el('tr', {},
                    el('td', {
                        title: r.name,
                        style: { ...cell, textAlign: 'left', whiteSpace: 'normal', wordBreak: 'break-word' }
                    }, r.name),
                    el('td', { style: cell }, fmt(r.rate)),
                    el('td', { style: cell }, stepper),
                    discCell,
                    finalCell));
                view.rows.set(r.key, { stepper, discCell, finalCell });
            });

            let sub = null;
            if (rows.length > 1) {
                sub = { rate: el('td', { style: cell }), disc: el('td', { style: cell }), final: el('td', { style: cell }) };
                table.append(el('tr', { style: { fontWeight: 'bold' } },
                    el('td', { style: { ...cell, textAlign: 'left' } }, 'Subtotal'),
                    sub.rate, el('td', { style: cell }, ''), sub.disc, sub.final));
            }
            body.append(table);
            view.groups[g.id] = { stepper: groupStepper, sub };
        });

        const totals = {};
        const line = (key, label, bold) => {
            totals[key] = el('span', {});
            return el('div', {
                style: { display: 'flex', justifyContent: 'space-between', fontWeight: bold ? 'bold' : 'normal' }
            }, el('span', {}, label), totals[key]);
        };
        body.append(el('div', { style: { marginTop: '8px', paddingTop: '4px', borderTop: '1px solid #ccc' } },
            line('total', 'Total'),
            line('itemDiscount', 'Test discounts'),
            line('rounding', settings.roundTo > 0 ? `Rounding to ${fmt(settings.roundTo)}` : 'Rounding'),
            line('discount', 'Total discount', true),
            line('payable', 'Payable', true)));
        view.totals = totals;

        view.note = el('div', { style: { marginTop: '4px', color: '#888', fontSize: '10px' } },
            'Preview only: pick a discount to fill the bill.');
        body.append(view.note);
    }

    function updateBreakdown(result) {
        if (!view || !view.totals) return;

        GROUPS.forEach(g => {
            const gv = view.groups[g.id];
            if (!gv) return;

            // The group's own % (set in its box, or the default from the main %).
            let groupValue = groupPercent[g.id];
            if (groupValue === null) {
                groupValue = basePercent ?? 0;
                if (g.id === 'imaging') groupValue = Math.min(groupValue, settings.imagingCap);
                if (g.id === 'none') groupValue = 0;
            }

            // The box shows the % only if every test in the group has the same %, otherwise "-".
            const rows = result.rows.filter(r => r.group === g.id);
            const percents = new Set(rows.map(r => round2(r.percent)));
            const common = percents.size === 1 ? [...percents][0] : null;
            setStepper(gv.stepper, common, { fallback: groupValue });

            if (gv.sub) {
                const sum = f => rows.reduce((s, r) => s + r[f], 0);
                gv.sub.rate.textContent = fmt(sum('rate'));
                gv.sub.disc.textContent = fmt(sum('discount'));
                gv.sub.final.textContent = fmt(sum('final'));
            }
        });

        result.rows.forEach(r => {
            const rv = view.rows.get(r.key);
            if (!rv) return;
            const capped = r.requested > r.percent;
            if (r.takaKey) {
                setStepper(rv.stepper, round2(r.discount), {
                    warn: capped,
                    title: (capped
                        ? `Main % is ${fmt(r.requested)}%, capped at ${fmt(r.cap)}% for this test. `
                        : '') + `Discount in Taka (${fmt(round2(r.percent))}%). Type any amount; clear the box to go back to the default.`
                });
            } else {
                setStepper(rv.stepper, r.percent, {
                    warn: capped,
                    title: capped
                        ? `Main % is ${fmt(r.requested)}%, capped at ${fmt(r.cap)}% for this test. Type a % or press > to set any value.`
                        : 'Any % set here is used as is. Clear the box to go back to the default.'
                });
            }
            rv.discCell.textContent = fmt(r.discount);
            rv.finalCell.textContent = fmt(r.final);
        });

        view.totals.total.textContent = fmt(result.total);
        view.totals.itemDiscount.textContent = fmt(result.itemDiscount);
        view.totals.rounding.textContent = fmt(result.rounding);
        view.totals.discount.textContent = fmt(result.discount);
        view.totals.payable.textContent = fmt(result.payable);
        view.note.style.display = appliedSignature === null ? 'block' : 'none';
    }

    function updateActiveButton() {
        document.querySelectorAll('#floating-discount-panel button[data-rate]').forEach(btn => {
            const active = basePercent !== null && parseFloat(btn.dataset.rate) === basePercent;
            btn.style.background = active ? '#d6e9ff' : '#fafafa';
            btn.style.borderColor = active ? '#6aa8f0' : '#bbb';
            btn.dataset.active = active ? '1' : '';
        });
    }

    // Short notice when the bill changed and the discount was recalculated.
    let noticeTimer = null;
    function showChangeNotice() {
        const notice = document.querySelector('#discount-change-notice');
        if (!notice) return;
        notice.style.display = 'block';
        clearTimeout(noticeTimer);
        noticeTimer = setTimeout(() => { notice.style.display = 'none'; }, 4000);
    }

    // ================= CREDITS =================
    const CREDITS_HTML = 'Developed by: <a href="https://github.com/shawmik7/" target="_blank">shawmik7</a>';
    const CREDITS_STYLE = 'padding: 4px; font-size: 9px; text-align: center; background: #f1f1f1; border: 1px solid #ccc; border-radius: 4px; color: #555;';
    // Compact credit line (Settings and Breakdown): small light-grey text, no box.
    const CREDITS_MINI_HTML = 'Developed by <a href="https://github.com/shawmik7/" target="_blank">shawmik7</a>';
    const CREDITS_MINI_STYLE = 'font-size: 9px; line-height: 1.2; color: #a3abb5; text-align: right;';
    function creditsLine(extraStyle = '') {
        const line = document.createElement('div');
        line.className = 'dc-credits-mini';
        line.style.cssText = CREDITS_MINI_STYLE + extraStyle;
        line.innerHTML = CREDITS_MINI_HTML;
        return line;
    }

    // Credits for the Settings screen: a small floating box on the line above the buttons.
    function creditsPill() {
        const version = (typeof GM_info !== 'undefined' && GM_info.script && GM_info.script.version) || SCRIPT_VERSION;
        return el('div', {
            style: {
                position: 'absolute', top: '-22px', left: '50%', transform: 'translateX(-50%)',
                display: 'flex', alignItems: 'center', gap: '12px', whiteSpace: 'nowrap',
                padding: '5px 14px', borderRadius: '6px', color: '#5b6573',
                background: '#fff', border: '1px solid #d3dce8', boxShadow: '0 3px 12px rgba(43,76,126,0.18)'
            }
        },
            el('div', { style: { lineHeight: '1.3', textAlign: 'left' } },
                el('div', { style: { fontWeight: '600', color: '#2b4c7e', fontSize: '12px' } }, 'Discount Calculator v' + version),
                el('div', { style: { fontSize: '11px' } }, 'Developed by Sohanur Rahman Shawmik')),
            el('span', { style: { width: '1px', alignSelf: 'stretch', background: '#dbe3ee' } }),
            el('a', {
                href: 'https://github.com/shawmik7/', target: '_blank',
                style: { color: '#2b4c7e', textDecoration: 'none', fontWeight: '600', fontSize: '12px' }
            }, 'GitHub ↗'));
    }

    // ================= PANEL =================
    const PANEL_STATE_KEY = 'discountPanelCollapsed';
    let setBreakdown = () => {};

    function pageAllowed() {
        const part = String(settings.pageAddressContains || '').trim();
        return !part || location.href.includes(part);
    }

    // (Re)build the panel. Called at start and after settings are saved.
    function createPanel() {
        const old = document.getElementById('floating-discount-panel');
        if (old) {
            document.removeEventListener('mousemove', old._onMove);
            document.removeEventListener('mouseup', old._onUp);
            old.remove();
        }
        view = null;
        lastFound = null;
        addStyles();
        panelCollapsed = localStorage.getItem(PANEL_STATE_KEY) === 'true';

        const panel = document.createElement('div');
        panel.id = 'floating-discount-panel';
        Object.assign(panel.style, {
            position: 'fixed',
            right: '7px',
            bottom: '7px',
            zIndex: '9999',
            fontFamily: 'Segoe UI, sans-serif',
            fontSize: '11px',
            color: '#222',
            transform: `translate(${dragX}px, ${dragY}px)`
        });

        const boxStyle = 'background: #fefefe; border: 1px solid #ccc; border-radius: 7px; padding: 6px; box-shadow: 0 4px 10px rgba(0,0,0,0.1);';
        const quick = settings.quickButtons
            .map(p => parseFloat(p)).filter(p => !isNaN(p))
            .map(p => `<button data-rate="${p}">${fmt(p)}%</button>`).join('');

        panel.innerHTML = `
            <div id="dc-breakdown-arrow"></div>
            <div id="discount-breakdown" style="${boxStyle} position: absolute; right: calc(100% + 9px); bottom: 0; width: 430px; max-height: 70vh; overflow-y: auto; display: none;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 2px;">
                    <strong style="font-size: 12px;">Breakdown</strong>
                    <button id="close-breakdown" title="Close" style="background: none; border: none; font-size: 13px; cursor: pointer;">✕</button>
                </div>
                <div id="discount-breakdown-body"></div>
                <div class="dc-credits-mini" style="margin-top: 5px; ${CREDITS_MINI_STYLE}">${CREDITS_MINI_HTML}</div>
            </div>

            <div id="discount-main" style="${boxStyle} width: 135px;">
                <div id="discount-panel-header" style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px; cursor: move;">
                    <strong style="font-size: 12px;">Discount</strong>
                    <span style="display: flex; align-items: center;">
                        <button id="dc-open-settings" title="Settings" style="background: none; border: none; font-size: 13px; cursor: pointer; padding: 0 4px;">⚙</button>
                        <button id="toggle-panel" title="${panelCollapsed ? 'Maximize' : 'Minimize'}" style="background: none; border: none; font-size: 13px; cursor: pointer;">${panelCollapsed ? '+' : '⚊'}</button>
                    </span>
                </div>

                <div id="dc-missing" style="display: none; padding: 4px; background: #fde8e8; border: 1px solid #e08a8a; border-radius: 4px; font-size: 10px; color: #8a1f1f;">
                    Discount box not found on this page. Click ⚙ to set it.
                </div>

                <div id="discount-buttons" style="transition: max-height 0.3s ease, opacity 0.3s ease; overflow: hidden; ${panelCollapsed ? 'max-height: 0; opacity: 0;' : 'max-height: 500px; opacity: 1;'}">
                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 4px; margin-bottom: 6px;">
                        ${quick}
                    </div>

                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
                        <label for="manual-input" style="font-size: 10px;">Custom</label>
                        <span id="manual-input-slot"></span>
                    </div>

                    <div id="discount-change-notice" style="display: none; margin-bottom: 6px; padding: 4px; background: #fff4e6; border: 1px solid #e67e22; border-radius: 4px; font-size: 10px; color: #8a4b0f;">
                        Tests changed. Discount updated.
                    </div>

                    <div id="breakdown-toggle" style="cursor: pointer; font-size: 10px; color: #007BFF; margin: 4px 0 1px;">
                        ◄ Breakdown
                    </div>

                    <div class="dc-credits" style="margin-top: 6px; ${CREDITS_STYLE}">${CREDITS_HTML}</div>
                </div>
            </div>
        `;

        document.body.appendChild(panel);
        placePanel(panel);

        // Custom box: applies live as you type or press < >.
        panel.querySelector('#manual-input-slot').replaceWith(
            pctStepper(settings.customDefault, v => { if (v !== null) setBasePercent(v); },
                { id: 'manual-input', big: true, title: 'Discount % for all tests' }));

        const breakdownBox = panel.querySelector('#discount-breakdown');
        const breakdownToggle = panel.querySelector('#breakdown-toggle');

        // Discount rate buttons
        panel.querySelectorAll('button[data-rate]').forEach(btn => {
            Object.assign(btn.style, {
                padding: '3px',
                fontSize: '10px',
                border: '1px solid #bbb',
                borderRadius: '3px',
                background: '#fafafa',
                color: '#222',
                cursor: 'pointer',
                width: '100%'
            });
            btn.addEventListener('mouseenter', () => { if (!btn.dataset.active) btn.style.background = '#eee'; });
            btn.addEventListener('mouseleave', () => { if (!btn.dataset.active) btn.style.background = '#fafafa'; });
            btn.addEventListener('click', () => setBasePercent(parseFloat(btn.dataset.rate)));
        });
        updateActiveButton();

        panel.querySelector('#dc-open-settings').addEventListener('click', () => openSettings());

        // Breakdown open / close (closed on every page load)
        setBreakdown = open => {
            breakdownOpen = open;
            const show = open && !panelCollapsed && !!getField('discount');
            breakdownBox.style.display = show ? 'block' : 'none';
            panel.querySelector('#dc-breakdown-arrow').style.display = breakdownBox.style.display;
            if (show) placeBreakdown(panel);
            breakdownToggle.textContent = open ? '► Hide Breakdown' : '◄ Breakdown';
            if (open) refreshBreakdown();
        };
        breakdownToggle.addEventListener('click', () => setBreakdown(!breakdownOpen));
        panel.querySelector('#close-breakdown').addEventListener('click', () => setBreakdown(false));
        setBreakdown(breakdownOpen);

        // Minimize / maximize
        const toggleBtn = panel.querySelector('#toggle-panel');
        const buttonSection = panel.querySelector('#discount-buttons');
        toggleBtn.addEventListener('click', () => {
            panelCollapsed = !panelCollapsed;
            localStorage.setItem(PANEL_STATE_KEY, panelCollapsed);
            buttonSection.style.maxHeight = panelCollapsed ? '0' : '500px';
            buttonSection.style.opacity = panelCollapsed ? '0' : '1';
            toggleBtn.textContent = panelCollapsed ? '+' : '⚊';
            toggleBtn.title = panelCollapsed ? 'Maximize' : 'Minimize';
            setBreakdown(breakdownOpen);
        });

        // Dragging (by the header, not its buttons)
        let isDragging = false, startX = 0, startY = 0;
        const header = panel.querySelector('#discount-panel-header');
        header.addEventListener('mousedown', (e) => {
            if (e.target.closest('button')) return;
            isDragging = true;
            startX = e.clientX - dragX;
            startY = e.clientY - dragY;
            document.body.style.userSelect = 'none';
        });
        panel._onMove = (e) => {
            if (!isDragging) return;
            dragX = e.clientX - startX;
            dragY = e.clientY - startY;
            panel.style.transform = `translate(${dragX}px, ${dragY}px)`;
        };
        panel._onUp = () => {
            if (!isDragging) return;
            isDragging = false;
            document.body.style.userSelect = '';
            if (breakdownBox.style.display !== 'none') placeBreakdown(panel);
        };
        document.addEventListener('mousemove', panel._onMove);
        document.addEventListener('mouseup', panel._onUp);

        updatePageState();
    }

    // Put the panel at the saved position (kept on screen), plus any dragging done since.
    function placePanel(panel) {
        const w = document.documentElement.clientWidth, h = document.documentElement.clientHeight;
        const pos = settings.panelPosition || {};
        const pw = panel.offsetWidth || 150, ph = panel.offsetHeight || 60;
        const right = Math.min(Math.max(0, parseFloat(pos.right) || 0), Math.max(0, w - pw));
        const bottom = Math.min(Math.max(0, parseFloat(pos.bottom) || 0), Math.max(0, h - ph));
        panel.style.right = right + 'px';
        panel.style.bottom = bottom + 'px';
        panel.style.transform = `translate(${dragX}px, ${dragY}px)`;
    }

    // Open the breakdown on the side of the panel that has room.
    function placeBreakdown(panel) {
        const box = panel.querySelector('#discount-breakdown');
        const r = panel.getBoundingClientRect();
        const w = document.documentElement.clientWidth, h = document.documentElement.clientHeight;
        const need = 444 + 9 + 4;                                  // breakdown width + gap + margin
        const right = r.left < need && (w - r.right) > r.left;     // not enough room on the left
        const down = r.top + r.height / 2 < h / 2;                 // panel in the top half
        panel.classList.toggle('dc-open-right', right);
        panel.classList.toggle('dc-open-down', down);
        Object.assign(box.style, right ? { right: 'auto', left: 'calc(100% + 9px)' } : { left: 'auto', right: 'calc(100% + 9px)' });
        Object.assign(box.style, down ? { bottom: 'auto', top: '0' } : { top: 'auto', bottom: '0' });
        const room = down ? h - r.top - 8 : r.bottom - 8;
        box.style.maxHeight = Math.max(160, Math.min(room, h * 0.7)) + 'px';
    }

    window.addEventListener('resize', () => {
        const panel = document.getElementById('floating-discount-panel');
        if (!panel) return;
        placePanel(panel);
        if (panel.querySelector('#discount-breakdown').style.display !== 'none') placeBreakdown(panel);
    });

    // Show / hide the panel and the "not found" note to match the current page.
    let lastFound = null;
    function updatePageState() {
        const panel = document.getElementById('floating-discount-panel');
        if (!panel) return;
        panel.style.display = pageAllowed() ? 'flex' : 'none';
        const found = !!getField('discount');
        if (found === lastFound) return;
        lastFound = found;
        panel.querySelector('#dc-missing').style.display = found ? 'none' : 'block';
        panel.querySelector('#discount-buttons').style.display = found ? '' : 'none';
        setBreakdown(breakdownOpen);
    }

    // Every second: follow page changes, and if tests are added, removed or repriced after a
    // discount was applied, recalculate and fill the fields again automatically.
    function startWatcher() {
        lastSeenSignature = signature(readTests());
        setInterval(() => {
            const panel = document.getElementById('floating-discount-panel');
            if (!panel) return;
            updatePageState();
            if (!pageAllowed() || !getField('discount')) return;

            const tests = readTests();
            const sig = signature(tests);
            if (sig === lastSeenSignature) return;
            lastSeenSignature = sig;
            if (appliedSignature !== null) {
                apply();
                showChangeNotice();
            } else {
                renderBreakdown(tests);
            }
        }, 1000);
    }

    // ================= FIELD PICKER =================
    // Short description of an element for the picker tooltip: tag#id.class [name="…"]
    function elementLabel(node) {
        let t = tagOf(node);
        if (node.id) t += '#' + node.id;
        const cls = [...node.classList].slice(0, 2);
        if (cls.length) t += '.' + cls.join('.');
        const name = node.getAttribute('name');
        if (name) t += ` [name="${name}"]`;
        return t;
    }

    // Click-to-pick: highlights what is under the mouse, the next click chooses it.
    // The click is kept from reaching the web app. A small tooltip shows the element's
    // id and (via describe) what would be saved if you clicked.
    function startPicker(message, onPick, onCancel, describe) {
        const highlight = el('div', {
            style: {
                position: 'fixed', pointerEvents: 'none', zIndex: '2147483646',
                border: '2px solid #e67e22', background: 'rgba(230,126,34,0.15)', borderRadius: '2px', display: 'none'
            }
        });
        const banner = el('div', {
            style: {
                position: 'fixed', top: '10px', left: '50%', transform: 'translateX(-50%)', zIndex: '2147483647',
                background: '#2b4c7e', color: '#fff', padding: '8px 14px', borderRadius: '6px',
                fontFamily: 'Segoe UI, sans-serif', fontSize: '13px', boxShadow: '0 4px 14px rgba(0,0,0,0.3)',
                display: 'flex', gap: '12px', alignItems: 'center'
            }
        });
        banner.innerHTML = message;
        const cancelBtn = el('button', {
            type: 'button',
            style: { fontSize: '12px', padding: '2px 10px', cursor: 'pointer', borderRadius: '3px', border: '1px solid #fff', background: 'transparent', color: '#fff' }
        }, 'Cancel (Esc)');
        banner.append(cancelBtn);
        const tooltip = el('div', {
            style: {
                position: 'fixed', pointerEvents: 'none', zIndex: '2147483647', display: 'none',
                background: 'rgba(20,28,40,0.92)', color: '#fff', padding: '4px 7px', borderRadius: '4px',
                fontFamily: 'Consolas, monospace', fontSize: '11px', lineHeight: '1.45',
                maxWidth: '460px', whiteSpace: 'pre-wrap', wordBreak: 'break-all',
                boxShadow: '0 2px 8px rgba(0,0,0,0.3)'
            }
        });
        const ui = el('div', { id: 'dc-picker' }, highlight, tooltip, banner);
        document.body.append(ui);

        const blockTypes = ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'click', 'dblclick', 'contextmenu', 'touchstart', 'touchend'];

        let lastTarget = null;
        const move = e => {
            const t = e.target;
            if (!t || isOurUI(t) || t === document.documentElement || t === document.body) {
                highlight.style.display = 'none';
                tooltip.style.display = 'none';
                lastTarget = null;
                return;
            }
            // What a click here would pick (a cell's box rather than the cell, etc.)
            const node = resolvePicked(t);
            const r = node.getBoundingClientRect();
            Object.assign(highlight.style, {
                display: 'block', left: r.left - 2 + 'px', top: r.top - 2 + 'px',
                width: r.width + 4 + 'px', height: r.height + 4 + 'px'
            });

            if (node !== lastTarget) {
                lastTarget = node;
                const lines = [node.id ? 'id: ' + node.id : 'id: (none)', elementLabel(node)];
                if (describe) {
                    let saved;
                    try { saved = describe(node); } catch (err) { saved = null; }
                    lines.push('→ ' + (saved || 'cannot pick this one'));
                }
                tooltip.textContent = lines.join('\n');
            }

            // Next to the mouse, kept inside the window.
            tooltip.style.display = 'block';
            const tw = tooltip.offsetWidth, th = tooltip.offsetHeight;
            let x = e.clientX + 14, y = e.clientY + 16;
            if (x + tw > window.innerWidth - 4) x = e.clientX - tw - 10;
            if (y + th > window.innerHeight - 4) y = e.clientY - th - 10;
            tooltip.style.left = Math.max(4, x) + 'px';
            tooltip.style.top = Math.max(4, y) + 'px';
        };
        const block = e => {
            if (isOurUI(e.target)) return;                 // let the Cancel button work
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            if (e.type === 'click') finish(e.target);
        };
        const key = e => {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                cleanup();
                if (onCancel) onCancel();
            }
        };
        function cleanup() {
            window.removeEventListener('mousemove', move, true);
            blockTypes.forEach(t => window.removeEventListener(t, block, true));
            window.removeEventListener('keydown', key, true);
            ui.remove();
        }
        function finish(target) {
            cleanup();
            onPick(target);
        }

        window.addEventListener('mousemove', move, true);
        blockTypes.forEach(t => window.addEventListener(t, block, true));
        window.addEventListener('keydown', key, true);
        cancelBtn.addEventListener('click', () => { cleanup(); if (onCancel) onCancel(); });
    }

    // ---------- Building selectors from a picked element ----------
    const CONTROLS = 'input:not([type="hidden"]), select, textarea';
    const tagOf = node => node.tagName.toLowerCase();
    const cssEsc = s => (window.CSS && CSS.escape) ? CSS.escape(s) : String(s).replace(/([^\w-])/g, '\\$1');
    const cssStr = s => String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const looksGenerated = s => /^\d/.test(s) || /^(ext-|ember|react|ui-id-|jq|gen)\d/i.test(s) || /[0-9a-f]{8,}/i.test(s);
    const BAD_CLASS = /^(is-|has-|ui-state|focus|active|hover|selected|current|error|invalid|valid|ng-|disabled|apex-item-has)/i;

    // If a cell or wrapper was clicked, use the box inside it.
    function resolvePicked(node) {
        if (node.matches(CONTROLS)) return node;
        const inside = node.querySelectorAll(CONTROLS);
        if (inside.length === 1) return inside[0];
        const cellEl = node.closest('td, th, [role="gridcell"]');
        if (cellEl && !isOurUI(cellEl)) {
            const c = cellEl.querySelectorAll(CONTROLS);
            if (c.length === 1) return c[0];
            if (c.length === 0) return cellEl;
        }
        return node;
    }

    function classSelector(node) {
        const classes = [...node.classList].filter(c => !BAD_CLASS.test(c) && !/\d{3,}/.test(c)).slice(0, 3);
        return classes.length ? tagOf(node) + classes.map(c => '.' + cssEsc(c)).join('') : null;
    }

    // tag[attribute="value"] candidates, the most telling attributes first
    function attrSelectors(node) {
        const skip = ['id', 'class', 'style', 'value', 'title', 'tabindex', 'autocomplete', 'size', 'maxlength',
            'readonly', 'disabled', 'checked', 'selected', 'spellcheck', 'list', 'width', 'height', 'align', 'nowrap'];
        const rank = n => n === 'name' ? 0 : n === 'headers' ? 1 : n.startsWith('data-') ? 2 :
            n.startsWith('aria-') ? 3 : n === 'placeholder' ? 4 : n === 'type' ? 9 : 5;
        return [...node.attributes]
            .filter(a => !skip.includes(a.name) && !a.name.startsWith('on') && a.value && a.value.length <= 60 && !/\d{4,}/.test(a.value))
            .sort((a, b) => rank(a.name) - rank(b.name))
            .map(a => `${tagOf(node)}[${a.name}="${cssStr(a.value)}"]`);
    }

    // For ids with a row number in them (f04_0001, ITEM_3_NAME): match the parts around the number.
    function idPatternSelectors(node) {
        const m = node.id && node.id.match(/^(.*?)(\d+)(\D*)$/);
        if (!m) return [];
        const [, pre, , post] = m;
        const tag = tagOf(node);
        const out = [];
        if (pre.length >= 2 && post) out.push(`${tag}[id^="${cssStr(pre)}"][id$="${cssStr(post)}"]`);
        if (pre.length >= 2 && !post) out.push(`${tag}[id^="${cssStr(pre)}"]`);
        if (post.length >= 3) out.push(`${tag}[id$="${cssStr(post)}"]`);
        return out;
    }

    // tag:nth-child path from an ancestor down to the element
    function pathFrom(node, ancestor) {
        const parts = [];
        let n = node;
        while (n && n !== ancestor) {
            const p = n.parentElement;
            if (!p) break;
            parts.unshift(`${tagOf(n)}:nth-child(${[...p.children].indexOf(n) + 1})`);
            n = p;
        }
        return parts.join(' > ');
    }

    // Nearest ancestor with a usable, unique id
    function stableAnchor(node) {
        for (let n = node; n && n !== document.body; n = n.parentElement) {
            if (n.id && !looksGenerated(n.id) && !/\d+$/.test(n.id.replace(/^[A-Za-z]+\d+_/, ''))) {
                const sel = '#' + cssEsc(n.id);
                if (qAll(sel).length === 1) return { node: n, sel };
            }
        }
        return null;
    }

    // A selector that finds exactly this one element on the page.
    function singleSelector(node) {
        const cands = [];
        if (node.id && !looksGenerated(node.id)) cands.push('#' + cssEsc(node.id));
        cands.push(...attrSelectors(node));
        const cls = classSelector(node);
        if (cls) cands.push(cls);
        const anchor = stableAnchor(node.parentElement);
        if (anchor) {
            [...attrSelectors(node), cls].filter(Boolean).forEach(c => cands.push(`${anchor.sel} ${c}`));
            cands.push(`${anchor.sel} > ${pathFrom(node, anchor.node)}`);
        }
        if (node.id) cands.push('#' + cssEsc(node.id));
        cands.push(`body > ${pathFrom(node, document.body)}`);
        return cands.find(c => { const m = qAll(c); return m.length === 1 && m[0] === node; }) || null;
    }

    // The row that holds a test: a table row, a grid row, or a repeating block.
    function findRow(node) {
        const r = node.closest('tr, [role="row"]');
        if (r && !isOurUI(r)) return { node: r, sel: r.matches('tr') ? 'tr' : '[role="row"]' };
        for (let n = node.parentElement; n && n.parentElement && n !== document.body; n = n.parentElement) {
            const twins = [...n.parentElement.children].filter(c => c !== n && c.tagName === n.tagName && c.className === n.className);
            if (twins.length) return { node: n, sel: classSelector(n) || tagOf(n) };
        }
        const p = node.parentElement;
        return { node: p, sel: classSelector(p) || tagOf(p) };
    }

    // From the test name in one row: a selector that finds the test name in EVERY row,
    // so rows added later (e.g. after pressing Enter) are found too.
    function testNameSelectors(node) {
        const row = findRow(node);
        const anchor = stableAnchor(row.node.parentElement);
        const base = [...idPatternSelectors(node), ...attrSelectors(node), classSelector(node)].filter(Boolean);
        const cands = [...base];
        if (anchor) base.forEach(c => cands.push(`${anchor.sel} ${c}`));
        cands.push(`${anchor ? anchor.sel + ' ' : ''}${row.sel} > ${pathFrom(node, row.node)}`);

        const good = cands.find(c => {
            const matches = qAll(c);
            if (!matches.includes(node)) return false;
            const rows = matches.map(m => closestOf(m, row.sel));
            return rows.every(r => r && r.parentElement === row.node.parentElement) && new Set(rows).size === rows.length;
        });
        return good ? { testName: good, testRow: row.sel } : null;
    }

    // The price, relative to the row of a test.
    function testPriceSelector(node, row) {
        const cands = [...idPatternSelectors(node), ...attrSelectors(node), classSelector(node), `:scope > ${pathFrom(node, row)}`]
            .filter(Boolean);
        return cands.find(c => { const m = qAll(c, row); return m.length === 1 && m[0] === node; }) || null;
    }

    // Something stable from the current address for "Use this page".
    function guessPageFilter() {
        const apexOld = location.href.match(/f\?p=(\d+):(\d+)/i);
        if (apexOld) return `f?p=${apexOld[1]}:${apexOld[2]}:`;
        return location.pathname;
    }

    // ================= SETTINGS SCREEN =================
    function openSettings(startFrom) {
        if (document.getElementById('dc-settings')) return;
        addStyles();
        const draft = startFrom ? clone(startFrom) : clone(settings);

        const overlay = el('div', {
            id: 'dc-settings',
            style: {
                position: 'fixed', inset: '0', zIndex: '2147483640', background: 'rgba(0,0,0,0.35)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontFamily: 'Segoe UI, sans-serif', fontSize: '12px', color: '#222'
            }
        });
        const box = el('div', {
            style: {
                background: '#fff', width: '680px', maxWidth: '96vw', maxHeight: '92vh', display: 'flex', flexDirection: 'column',
                borderRadius: '8px', boxShadow: '0 8px 30px rgba(0,0,0,0.35)', overflow: 'hidden'
            }
        });
        const content = el('div', { style: { padding: '10px 16px 30px', overflowY: 'auto' } });
        overlay.append(box);

        const inputStyle = { fontSize: '12px', padding: '3px 5px', border: '1px solid #aab4c2', borderRadius: '3px', background: '#fff', color: '#222' };
        const mono = { fontFamily: 'Consolas, monospace', fontSize: '11px' };
        const section = (title, ...children) => el('div', {},
            el('div', {
                style: {
                    fontWeight: 'bold', color: '#2b4c7e', fontSize: '13px', margin: '14px 0 6px',
                    borderBottom: '1px solid #e3e8ef', paddingBottom: '3px'
                }
            }, title), ...children);
        const help = text => el('div', { style: { color: '#666', fontSize: '11px', margin: '0 0 6px' } }, text);
        const btn = (label, onclick, kind) => el('button', { type: 'button', class: 'dc-btn' + (kind ? ' ' + kind : ''), onclick }, label);
        const textBox = (value, onInput, style = {}) => el('input', {
            type: 'text', value: value ?? '', style: { ...inputStyle, ...style }, oninput: e => onInput(e.target.value)
        });
        const numBox = (value, onInput, style = {}) => el('input', {
            type: 'number', step: 'any', value, style: { ...inputStyle, width: '70px', ...style },
            oninput: e => { const v = parseFloat(e.target.value); if (!isNaN(v)) onInput(v); }
        });
        const line = (label, ...children) => el('div', {
            style: { display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '5px' }
        }, el('span', { style: { width: '150px', flexShrink: '0' } }, label), ...children);

        // ---------- Header ----------
        box.append(el('div', {
            style: {
                background: '#2b4c7e', color: '#fff', padding: '8px 16px', display: 'flex',
                justifyContent: 'space-between', alignItems: 'center'
            }
        }, el('strong', { style: { fontSize: '14px' } }, 'Discount Calculator — Settings'),
            el('span', { style: { fontSize: '11px', opacity: '0.85' } }, 'Saved on this computer only')));

        // ---------- Page fields ----------
        const fieldInputs = {};
        const status = {};
        const preview = el('div', {
            style: { background: '#f7f9fb', border: '1px solid #e3e8ef', borderRadius: '4px', padding: '5px 7px', ...mono, maxHeight: '110px', overflowY: 'auto' }
        });
        const pickMessage = el('div', { style: { fontSize: '11px', margin: '4px 0', minHeight: '14px' } });
        const say = (text, ok) => { pickMessage.textContent = text; pickMessage.style.color = ok ? '#24723a' : '#a12a2a'; };

        const fieldLine = (key, label, pick) => {
            fieldInputs[key] = textBox(draft.fields[key], v => { draft.fields[key] = v.trim(); refreshStatus(); }, { ...mono, flex: '1', minWidth: '0' });
            status[key] = el('span', { style: { width: '120px', flexShrink: '0', fontSize: '11px' } });
            return line(label, fieldInputs[key], pick ? btn('Pick', pick, 'pick') : el('span', { style: { width: '44px', flexShrink: '0' } }), status[key]);
        };
        const setFieldText = (key, value) => { draft.fields[key] = value; fieldInputs[key].value = value; };

        // Hide the settings while picking, then come back.
        const pick = (message, handle, describe) => {
            overlay.style.display = 'none';
            startPicker(message, target => {
                overlay.style.display = 'flex';
                handle(resolvePicked(target));
                refreshStatus();
            }, () => { overlay.style.display = 'flex'; }, describe);
        };

        // What would be saved, for the picker tooltip
        const priceRowOf = node => {
            const row = closestOf(node, draft.fields.testRow);
            const hasName = row && qAll(draft.fields.testName).some(n => closestOf(n, draft.fields.testRow) === row);
            return hasName ? row : null;
        };

        const pickSingle = (key, what) => () => pick(`Click the <b>${what}</b> on the receipt page.`, node => {
            const sel = singleSelector(node);
            if (!sel) return say(`Could not make a selector for that element. Type one in the ${what} line.`, false);
            setFieldText(key, sel);
            say(`${what[0].toUpperCase() + what.slice(1)} set: ${sel}`, true);
        }, node => singleSelector(node));

        const pickName = () => pick('Click the <b>test name</b> of the FIRST test in the test table.', node => {
            const r = testNameSelectors(node);
            if (!r) return say('Could not find a pattern for that test name. Add a second test and try again, or type a selector.', false);
            setFieldText('testName', r.testName);
            setFieldText('testRow', r.testRow);
            say(`Test name set. Now pick the price of the same test.`, true);
        }, node => { const r = testNameSelectors(node); return r ? r.testName : null; });

        const pickPrice = () => {
            if (!qAll(draft.fields.testName).length) return say('Pick the test name first.', false);
            pick('Click the <b>price</b> of the SAME test (same row).', node => {
                const row = priceRowOf(node);
                if (!row) return say('That is not in the same row as a test name. Pick the price in the same row.', false);
                const sel = testPriceSelector(node, row);
                if (!sel) return say('Could not make a selector for that price. Type one in the "Test price" line.', false);
                setFieldText('testPrice', sel);
                say(`Test price set: ${sel}`, true);
            }, node => {
                const row = priceRowOf(node);
                return row ? testPriceSelector(node, row) : 'not in a row with a test name';
            });
        };

        function refreshStatus() {
            const show = (key, text, color) => { status[key].textContent = text; status[key].style.color = color; };
            const green = '#24723a', red = '#a12a2a', orange = '#b35c00';
            ['discount', 'remark'].forEach(k => {
                const sel = draft.fields[k];
                if (!sel) return show(k, '✗ empty', red);
                if (!selectorIsValid(sel)) return show(k, '✗ invalid', red);
                const n = qAll(sel).length;
                if (n === 0) show(k, '✗ not found', red);
                else if (n === 1) show(k, '✓ found', green);
                else show(k, `⚠ ${n} found, 1st used`, orange);
            });
            const f = draft.fields;
            if (!selectorIsValid(f.testName)) show('testName', '✗ invalid', red);
            else { const n = qAll(f.testName).length; show('testName', n ? `✓ ${n} found` : '✗ not found', n ? green : red); }

            const rows = readRows(f);
            if (!f.testRow || !selectorIsValid(f.testRow)) show('testRow', '✗ invalid', red);
            else show('testRow', rows.length ? `✓ ${rows.length} rows` : '✗ none', rows.length ? green : red);

            const priced = rows.filter(r => r.hasPrice).length;
            if (!selectorIsValid(f.testPrice)) show('testPrice', '✗ invalid', red);
            else show('testPrice', rows.length && priced === rows.length ? `✓ ${priced} found` : `${priced ? '⚠' : '✗'} ${priced} of ${rows.length}`,
                rows.length && priced === rows.length ? green : (priced ? orange : red));

            const filled = rows.filter(r => r.name);
            preview.replaceChildren(
                el('div', { style: { color: '#555', marginBottom: '2px' } },
                    `Tests the script sees now: ${filled.filter(r => r.rate > 0).length}` +
                    (rows.length > filled.length ? ` (+${rows.length - filled.length} empty row${rows.length - filled.length > 1 ? 's' : ''})` : '')),
                ...filled.slice(0, 30).map(r => el('div', {},
                    `${r.name} — `, r.rate > 0 ? fmt(r.rate) : el('span', { style: { color: red } }, r.hasPrice ? 'no price' : 'price not found'))));
        }

        content.append(section('Receipt page fields',
            help('Click "Pick", then click the field on the receipt page. ✓ means the script finds it now. For the test table: add at least one test first, pick its name, then its price. Rows added later are found by the same pattern.'),
            fieldLine('discount', 'Discount box', pickSingle('discount', 'discount box')),
            fieldLine('remark', 'Remark box', pickSingle('remark', 'remark box')),
            fieldLine('testName', 'Test name (every row)', pickName),
            fieldLine('testPrice', 'Test price (in the row)', pickPrice),
            fieldLine('testRow', 'Test row (set by Pick)', null),
            pickMessage,
            preview));

        // ---------- Page ----------
        const pageBox = textBox(draft.pageAddressContains, v => { draft.pageAddressContains = v.trim(); }, { ...mono, flex: '1' });
        content.append(section('Receipt page address',
            help('Show the panel only on pages whose address contains this text. Leave empty to show it on every page of the app. (Which web addresses the script runs on is set in Tampermonkey: Dashboard → this script → Settings → User matches.)'),
            line('Address contains', pageBox, btn('Use this page', () => { pageBox.value = guessPageFilter(); draft.pageAddressContains = pageBox.value; })),
            el('div', { style: { ...mono, color: '#777', wordBreak: 'break-all' } }, 'This page: ' + location.href)));

        // ---------- Events ----------
        const check = (key, label) => el('label', { style: { marginRight: '14px', cursor: 'pointer' } },
            el('input', { type: 'checkbox', checked: !!draft.events[key], onchange: e => { draft.events[key] = e.target.checked; } }), ' ', label);
        content.append(section('After filling the discount box, tell the page:',
            help('If the app does not notice the new discount, try turning on more of these.'),
            el('div', {}, check('input', 'input'), check('change', 'change'), check('enterKey', 'Enter key'), check('blur', 'leaving the box (blur)'))));

        // ---------- Rules ----------
        const rulesBox = el('div');
        const renderRules = () => {
            rulesBox.replaceChildren(
                ...draft.rules.map((r, i) => el('div', { style: { display: 'flex', gap: '6px', alignItems: 'center', marginBottom: '3px' } },
                    textBox(r.match, v => { r.match = v; }, { flex: '1' }),
                    numBox(r.cap, v => { r.cap = v; }), '%',
                    btn('✕', () => { draft.rules.splice(i, 1); renderRules(); }))),
                btn('+ Add rule', () => { draft.rules.push({ match: '', cap: 0 }); renderRules(); }));
        };
        renderRules();
        const imagingList = el('textarea', {
            rows: 4, style: { ...inputStyle, width: '100%', ...mono },
            oninput: e => { draft.imagingKeywords = e.target.value.split('\n').map(s => s.trim()).filter(Boolean); }
        });
        imagingList.value = draft.imagingKeywords.join('\n');
        const takaList = el('textarea', {
            rows: 3, style: { ...inputStyle, width: '100%', ...mono },
            oninput: e => { draft.takaTests = e.target.value.split('\n').map(s => s.trim()).filter(Boolean); }
        });
        takaList.value = (draft.takaTests || []).join('\n');
        content.append(section('Discount caps (main buttons and Custom box only)',
            help('A test whose name contains the text gets at most that %. 0 = no discount. Not case-sensitive. If several match, the lowest cap wins.'),
            rulesBox,
            el('div', { style: { marginTop: '8px' } },
                line('Imaging cap', numBox(draft.imagingCap, v => { draft.imagingCap = v; }), '%'),
                help('Imaging tests: names containing any of these (one per line):'),
                imagingList)));

        content.append(section('Show discount in Taka',
            help('Tests whose name contains any of these (one per line) show their discount in Taka instead of %, in the breakdown and in the remark. The remark uses the text you write here, in capitals, e.g. "ECHO" gives "DISCOUNT BY DR (30%, ECHO 600 TK)". The main buttons still work it out by %, with the usual caps.'),
            takaList));

        // ---------- Main panel ----------
        const quickBox = textBox(draft.quickButtons.join(', '), v => {
            draft.quickButtons = v.split(/[,\s]+/).map(parseFloat).filter(n => !isNaN(n));
        }, { width: '160px' });
        content.append(section('Main panel',
            line('Quick buttons (%)', quickBox, el('span', { style: { color: '#777' } }, 'separated by commas')),
            line('Custom box starts at', numBox(draft.customDefault, v => { draft.customDefault = v; }), '%'),
            line('Round payable down to', numBox(draft.roundTo, v => { draft.roundTo = v; }), el('span', { style: { color: '#777' } }, 'taka (0 = no rounding)'))));

        // ---------- Panel position ----------
        const posRight = numBox(draft.panelPosition.right, v => { draft.panelPosition.right = Math.max(0, Math.round(v)); });
        const posBottom = numBox(draft.panelPosition.bottom, v => { draft.panelPosition.bottom = Math.max(0, Math.round(v)); });
        const posMessage = el('span', { style: { fontSize: '11px' } });
        const setPos = (right, bottom) => {
            draft.panelPosition = { right, bottom };
            posRight.value = right;
            posBottom.value = bottom;
        };
        content.append(section('Panel position',
            help('Where the panel sits when a page opens. Drag the panel (by its "Discount" title) to where it should stay, open Settings, click "Use current panel position", then Save.'),
            line('From the right edge', posRight, 'px'),
            line('From the bottom edge', posBottom, 'px'),
            el('div', { style: { display: 'flex', gap: '6px', alignItems: 'center' } },
                btn('Use current panel position', () => {
                    const panel = document.getElementById('floating-discount-panel');
                    const r = panel && panel.getBoundingClientRect();
                    if (!r || !r.width) {
                        posMessage.textContent = 'The panel is not visible on this page.';
                        posMessage.style.color = '#a12a2a';
                        return;
                    }
                    const right = Math.max(0, Math.round(document.documentElement.clientWidth - r.right));
                    const bottom = Math.max(0, Math.round(document.documentElement.clientHeight - r.bottom));
                    setPos(right, bottom);
                    posMessage.textContent = `Got it: ${right} px from the right, ${bottom} px from the bottom. Click Save to keep it.`;
                    posMessage.style.color = '#24723a';
                }, 'pick'),
                btn('Bottom-right corner', () => {
                    setPos(DEFAULT_SETTINGS.panelPosition.right, DEFAULT_SETTINGS.panelPosition.bottom);
                    posMessage.textContent = '';
                }),
                posMessage)));

        // ---------- Remark ----------
        const R = draft.remark;
        content.append(section('Remark text',
            line('Doctor discount', textBox(R.doctor, v => { R.doctor = v; }, { flex: '1' })),
            line('Corporate discount', textBox(R.corporate, v => { R.corporate = v; }, { flex: '1' })),
            line('Corporate from', numBox(R.corporateFrom, v => { R.corporateFrom = v; }), '% or more on any test'),
            line('Imaging label', textBox(R.imaging, v => { R.imaging = v; }, { width: '160px' })),
            line('"Without" word', textBox(R.without, v => { R.without = v; }, { width: '160px' })),
            line('Taka word', textBox(R.taka, v => { R.taka = v; }, { width: '160px' }))));

        box.append(content);

        // ---------- Footer ----------
        const close = () => { clearInterval(timer); document.removeEventListener('keydown', onKey, true); overlay.remove(); };
        const reopenWith = s => { close(); openSettings(s); };
        const fileInput = el('input', {
            type: 'file', accept: '.json,application/json', style: { display: 'none' },
            onchange: e => {
                const file = e.target.files[0];
                if (!file) return;
                file.text().then(text => {
                    try { reopenWith(merge(DEFAULT_SETTINGS, JSON.parse(text))); }
                    catch (err) { alert('That file is not a settings file.'); }
                });
            }
        });
        const save = () => {
            draft.rules = draft.rules
                .filter(r => String(r.match).trim())
                .map(r => ({ match: String(r.match).trim().toLowerCase(), cap: clampPct(parseFloat(r.cap) || 0) }));
            draft.imagingCap = clampPct(draft.imagingCap);
            if (JSON.stringify(draft.panelPosition) !== JSON.stringify(settings.panelPosition)) {
                dragX = 0;
                dragY = 0;
            }
            settings = draft;
            saveSettings(settings);
            close();
            lastFound = null;
            createPanel();
            if (appliedSignature !== null && getField('discount')) apply();
        };
        box.append(el('div', {
            style: { position: 'relative', borderTop: '1px solid #e3e8ef', padding: '24px 16px 9px', display: 'flex', gap: '6px', alignItems: 'center', background: '#f7f9fb' }
        },
            creditsPill(),
            btn('Reset to defaults', () => {
                if (confirm('Put every setting back to the defaults in the script? (Nothing is saved until you click Save.)')) reopenWith(DEFAULT_SETTINGS);
            }),
            btn('Export', () => {
                const blob = new Blob([JSON.stringify(draft, null, 2)], { type: 'application/json' });
                const a = el('a', { href: URL.createObjectURL(blob), download: 'discount-calculator-settings.json' });
                document.body.append(a);
                a.click();
                a.remove();
            }),
            btn('Import', () => fileInput.click()),
            fileInput,
            el('span', { style: { flex: '1' } }),
            btn('Cancel', close),
            btn('Save', save, 'primary')));

        const onKey = e => { if (e.key === 'Escape' && overlay.style.display !== 'none' && !document.getElementById('dc-picker')) close(); };
        document.addEventListener('keydown', onKey, true);

        document.body.append(overlay);
        refreshStatus();
        const timer = setInterval(() => { if (overlay.style.display !== 'none') refreshStatus(); }, 1000);
    }

    // ================= START =================
    if (typeof GM_registerMenuCommand === 'function') {
        GM_registerMenuCommand('Discount Calculator settings', () => openSettings());
    }
    createPanel();
    startWatcher();
})();
