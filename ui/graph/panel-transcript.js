// Find / Transcript controls for the Graph stage node inspector
// (`ui/graph/panel.js`): what was said in an input, read by `ui/transcript.js`
// (Parakeet by default, a chosen Whisper folder if one was picked), and a
// phrase search over it, on input/source nodes and in the Graph summary panel.

import { el, div, span, put, head, row } from '../dom.js';
import { clock } from '../format.js';
import { inputs as documentInputs } from '../inputs.js';
import { project, timelineTime } from '../project.js';
import { setPlayhead } from '../transport.js';
import * as transcriptModel from '../transcript.js';

let phraseQuery = '';

/// `Get model` (or `Stop` while it runs) when there is nothing to read with.
function getModelButton(redraw) {
    const going = transcriptModel.gettingModel();
    return el('button', {
        cls: 'tiny' + (going ? '' : ' primary'), 'data-f': going ? 'grmodelstop' : 'grmodelget',
        text: going ? 'Stop' : 'Get model',
        title: going ? 'Stop the download; the next press carries on from here'
                     : 'Download the Parakeet speech model (2.5 GB), the one supercut reads with',
        on: { click: () => {
            if (going) transcriptModel.stopGettingModel(); else transcriptModel.getModel();
            redraw();
        } },
    });
}

function modelPickButton(redraw) {
    return el('button', {
        cls: 'tiny', 'data-f': 'grmodelpick', text: 'Whisper…',
        title: 'Read with a Whisper model instead: choose its directory (config.json, ' +
               'model.safetensors, vocab.json, merges.txt). Whisper is told the language.',
        on: { click: () => {
            if (typeof showOpenFolderDialog !== 'function') return;
            const picked = showOpenFolderDialog(transcriptModel.modelPath() || null);
            const dir = picked && picked.length ? String(picked[0]) : '';
            if (!dir) return;
            transcriptModel.useModel(dir);
            redraw();
        } },
    });
}

function resolveNodeInput(node) {
    if (!node || node.kind !== 'input') return null;
    if (node.inputId) {
        const byId = documentInputs.find((i) => i.id === node.inputId);
        if (byId) return byId;
    }
    if (node.clip && node.clip.input) return node.clip.input;
    if (node.path) {
        const byPath = documentInputs.find((i) => i.path === node.path || i.name === node.path);
        if (byPath) return byPath;
    }
    if (Number.isInteger(node.index) && documentInputs[node.index]) {
        return documentInputs[node.index];
    }
    return null;
}

export function inputTranscriptRows(node, redraw) {
    const input = resolveNodeInput(node);
    if (!input || !transcriptModel.worthReading(input)) return [];
    return [
        head('Find / Transcript'),
        ...transcriptControlsForInput(input, redraw),
    ];
}

export function summaryTranscriptRows(redraw) {
    const soundInputs = documentInputs.filter((i) => transcriptModel.worthReading(i));
    if (!soundInputs.length) return [];
    const out = [head('Find / Transcript')];
    if (soundInputs.length > SUMMARY_EACH) {
        out.push(...manyInputsRows(soundInputs, redraw));
        return out;
    }
    for (const input of soundInputs) {
        out.push(div('gp-desc mono', input.name));
        out.push(...transcriptControlsForInput(input, redraw));
    }
    return out;
}

/// Over this many inputs with sound, the summary says them as one: a project
/// cut out of a VOD is dozens of files, and a name, a line and a Transcribe
/// button for each was a column nobody scrolls. One input's own controls are
/// still on its card.
export const SUMMARY_EACH = 4;

function manyInputsRows(inputs, redraw) {
    const out = [];
    let read = 0, reading = 0, failed = 0;
    for (const input of inputs) {
        const e = transcriptModel.readOf(input.id);
        if (!e) continue;
        if (e.state === 'reading') reading++;
        else if (e.state === 'failed') failed++;
        else read++;
    }
    const waiting = transcriptModel.waitingCount();
    const bits = [`${inputs.length} inputs with sound`, `${read} read`];
    if (reading) bits.push('reading 1');
    if (waiting) bits.push(`${waiting} waiting`);
    if (failed) bits.push(`${failed} would not read`);
    out.push(el('div', { cls: 'gp-desc dim', 'data-f': 'grtranscount', text: bits.join(' · ') }));

    const model = transcriptModel.readerName();
    if (!model && !read) {
        out.push(div('gp-desc dim', transcriptModel.gettingNote() ||
                     'there is no speech model here yet — Get model fetches the one supercut uses'));
        out.push(div('gp-actions', [getModelButton(redraw), modelPickButton(redraw)]));
        return out;
    }
    const unread = inputs.filter((i) => !transcriptModel.readOf(i.id)).length;
    out.push(div('gp-actions', [
        model && unread && !waiting ? el('button', {
            cls: 'tiny primary', 'data-f': 'grtranscribeall',
            text: unread === inputs.length ? 'Transcribe all' : `Transcribe the other ${unread}`,
            title: `Read what is said in each input's soundtrack, one after another (${model}).`,
            on: { click: () => { transcriptModel.transcribeAll(inputs); redraw(); } },
        }) : null,
        reading || waiting ? el('button', {
            cls: 'tiny', 'data-f': 'grtranscribestopall', text: 'Stop',
            title: 'Stop reading; what was read is kept',
            on: { click: () => { transcriptModel.stopAll(); redraw(); } },
        }) : null,
    ].filter(Boolean)));
    if (read || reading) out.push(...searchAllRows(inputs));
    return out;
}

/// A phrase search over every input read so far, each hit named by its input.
function searchAllRows(inputs) {
    const names = new Map(inputs.map((i) => [i.id, i.name]));
    const list = div('gp-filter-list');
    const renderHits = () => put(list, () => {
        const q = phraseQuery.trim();
        if (!q) return [];
        const hits = transcriptModel.search(q).filter((h) => names.has(h.inputId));
        if (!hits.length) return [div('gp-desc dim', 'no matching spoken segments')];
        // Said where it is on the timeline, which is where a press goes: the
        // time inside one of seventy-five cut files says nothing. A hit in an
        // input the edit does not use says so and is not a press.
        return hits.slice(0, 20).map((hit) => {
            const rows = transcriptModel.hitRows(hit, project.clips);
            const at = rows.length ? Math.max(0, rows[0].t) : -1;
            return el('button', {
                cls: 'gp-filter', 'data-hit-start': String(hit.start),
                'data-hit-at': at >= 0 ? String(at) : undefined,
                disabled: at < 0 ? true : undefined,
                title: names.get(hit.inputId) + (at >= 0 ? ' — jump the playhead to it'
                                                         : ' — not in the edit'),
                on: { click: () => { if (at >= 0) setPlayhead(at); } },
            }, [
                span(at >= 0 ? clock(at) : 'unused', 'gp-badge mono'),
                span(hit.text, 'dim'),
            ]);
        });
    });
    const field = el('input', {
        cls: 'wide', 'data-f': 'grfindphrase', type: 'text', value: phraseQuery,
        placeholder: 'search spoken words in all of them…',
        on: { input: () => { phraseQuery = field.value; renderHits(); } },
    });
    renderHits();
    return [row('Find words', field), list];
}

function transcriptControlsForInput(input, redraw) {
    const e = transcriptModel.readOf(input.id);
    const model = transcriptModel.readerName();
    const out = [];

    if (!e && !model) {
        out.push(div('gp-desc dim', transcriptModel.gettingNote() ||
                     'there is no speech model here yet — Get model fetches the one supercut uses'));
        out.push(div('gp-actions', [getModelButton(redraw), modelPickButton(redraw)]));
        return out;
    }
    if (!e) {
        out.push(div('gp-desc dim', `${model} · nothing has read this for words yet`));
        out.push(div('gp-actions', [
            el('button', {
                cls: 'tiny primary', 'data-f': 'grtranscribe', text: 'Transcribe',
                title: 'Read what is said in this input\'s soundtrack.',
                on: { click: () => { transcriptModel.transcribe(input); redraw(); } },
            }),
        ]));
        return out;
    }

    if (e.state === 'reading') {
        const r = e.result;
        const p = transcriptModel.progressOf(e);
        const bits = [];
        if (p.duration > 0) {
            bits.push(`${clock(p.read)} of ${clock(p.duration)}`);
            bits.push(`${Math.round((p.read / p.duration) * 100)}%`);
        } else bits.push('opening the soundtrack');
        if (r && r.segments.length) bits.push(`${r.segments.length} segments`);
        if (p.rate) bits.push(`${p.rate.toFixed(1)}× realtime`);
        if (p.left) bits.push(`about ${transcriptModel.showLeft(p.left)} left`);
        out.push(div('gp-desc dim', bits.join(' · ')));
        const slow = transcriptModel.whySlow();
        if (slow) out.push(div('gp-desc dim', slow));
        out.push(div('gp-actions', [
            el('button', {
                cls: 'tiny', 'data-f': 'grtranscribestop', text: 'Stop',
                on: { click: () => { transcriptModel.stopTranscribing(input.id); redraw(); } },
            }),
        ]));
        if (r && r.segments && r.segments.length) {
            out.push(...searchBoxRows(input, r));
        }
        return out;
    }

    if (e.state === 'failed') {
        out.push(div('gp-problems', div('gp-problem', e.error || 'will not read')));
        out.push(div('gp-actions', [
            el('button', {
                cls: 'tiny', 'data-f': 'grtranscribe', text: 'Again',
                on: { click: () => {
                    transcriptModel.dropTranscript(input.id);
                    transcriptModel.transcribe(input);
                    redraw();
                } },
            }),
            transcriptModel.readerName() ? null : getModelButton(redraw),
        ].filter(Boolean)));
        return out;
    }

    const r = e.result || { segments: [], read: 0, duration: 0 };
    const part = e.state === 'stopped' || (r.duration > 0 && r.read < r.duration - 0.5);
    out.push(div('gp-desc dim',
        `${r.segments.length} segment${r.segments.length === 1 ? '' : 's'}` +
        (part ? ` · first ${clock(r.read)} of ${clock(r.duration)}` : ' · all of it')));
    out.push(div('gp-actions', [
        part ? el('button', {
            cls: 'tiny', 'data-f': 'grtranscribe', text: 'Start over',
            on: { click: () => {
                transcriptModel.dropTranscript(input.id);
                transcriptModel.transcribe(input);
                redraw();
            } },
        }) : null,
        el('button', {
            cls: 'tiny', 'data-f': 'grtranscribeforget', text: 'Forget',
            on: { click: () => { transcriptModel.dropTranscript(input.id); redraw(); } },
        }),
    ].filter(Boolean)));

    if (r.segments && r.segments.length) {
        out.push(...searchBoxRows(input, r));
    }
    return out;
}

function searchBoxRows(input, r) {
    const list = div('gp-filter-list');
    const renderHits = () => put(list, () => {
        const q = phraseQuery.trim();
        const hits = q
            ? transcriptModel.searchIn(input.id, q)
            : r.segments.slice(0, 12).map((s) => ({
                  inputId: input.id, start: s.start, end: s.end, text: s.text, at: 0,
              }));
        if (!hits.length) return [div('gp-desc dim', 'no matching spoken segments')];
        return hits.slice(0, 20).map((hit) => el('button', {
            cls: 'gp-filter', 'data-hit-start': String(hit.start),
            title: 'Jump playhead to this spoken segment',
            on: { click: () => {
                const rows = transcriptModel.hitRows(hit, project.clips);
                const target = rows.length ? rows[0].t : hit.start;
                setPlayhead(Math.max(0, target));
            } },
        }, [
            span(clock(hit.start), 'gp-badge mono'),
            span(hit.text, 'dim'),
        ]));
    });

    const field = el('input', {
        cls: 'wide', 'data-f': 'grfindphrase', type: 'text', value: phraseQuery,
        placeholder: 'search spoken words…',
        on: { input: () => { phraseQuery = field.value; renderHits(); } },
    });
    renderHits();
    return [row('Find words', field), list];
}
