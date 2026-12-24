import { useCallback, useRef, useState, type DragEvent } from 'react';
import readXlsxFile from 'read-excel-file/browser';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Modal, Spinner, useToast } from './ui';
import type { Lang, Quiz } from '../../../shared/types';

interface ParsedQ {
  prompt: string;
  answer: string;
  wrong: string[];
}

function cleanHeader(c: unknown): string {
  return String(c ?? '')
    .toLowerCase()
    .replace(/[\u200f\u200e]/g, '')
    .replace(/[?:#*_\-–—.()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const HEADER_QUESTION = /^(question|questions|prompt|question text|statement|السؤال|سؤال|نص السؤال|نص سؤال)$/;
const HEADER_CORRECT = /^(correct|correct answer|answer|right answer|right|answer key|الإجابة|الإجابة الصحيحة|إجابة|إجابة صحيحة|الجواب|الجواب الصحيح|جواب|صح)$/;
const HEADER_WRONG = /^(wrong|wrong answer|wrong answers|incorrect|incorrect answer|incorrect answers|distractor|distractors|option|options|choice|choices|other|answer 2|answer 3|answer 4|إجابة خاطئة|إجابات خاطئة|خيار|خيارات|خطأ|بديل|بدائل)$/;

function looksLikeHeader(row: unknown[]): boolean {
  const cells = row.map(cleanHeader).filter(Boolean);
  if (!cells.length) return false;
  let hits = 0;
  for (const c of cells) {
    if (HEADER_QUESTION.test(c) || HEADER_CORRECT.test(c) || HEADER_WRONG.test(c) || /^(wrong|incorrect|option|choice)\s*\d+$/.test(c) || /^(خيار|إجابة|خطأ)\s*\d+$/.test(c)) hits++;
  }
  return hits >= 2 || (hits === 1 && cells.length <= 3);
}

export function normalizeRows(rows: unknown[][]): { list: ParsedQ[]; total: number } {
  const total = rows.length;
  const nonEmpty = rows.filter((r) => Array.isArray(r) && r.some((c) => String(c ?? '').trim() !== ''));
  if (!nonEmpty.length) return { list: [], total: 0 };
  let qIdx = 0;
  let aIdx = 1;
  let wrongIdx = [2, 3, 4];
  let data = nonEmpty;
  if (looksLikeHeader(nonEmpty[0])) {
    const h = nonEmpty[0].map(cleanHeader);
    const isWrong = (c: string) => HEADER_WRONG.test(c) || /^(wrong|incorrect|option|choice|distractor)\s*\d+$/.test(c) || /^(خيار|إجابة خاطئة|خطأ|بديل)\s*\d+$/.test(c);
    const isCorrect = (c: string) => HEADER_CORRECT.test(c) && !isWrong(c);
    const wi: number[] = [];
    h.forEach((c, i) => {
      if (isWrong(c)) wi.push(i);
    });
    let qi = h.findIndex((c) => HEADER_QUESTION.test(c));
    let ai = h.findIndex((c, i) => isCorrect(c) && !wi.includes(i));
    if (qi < 0) qi = 0;
    if (ai < 0) ai = h.findIndex((_c, i) => i !== qi && !wi.includes(i));
    if (ai < 0) ai = qi + 1;
    qIdx = qi;
    aIdx = ai;
    wrongIdx = wi.filter((i) => i !== qi && i !== ai).sort((a, b) => a - b);
    if (!wrongIdx.length) {
      const maxLen = Math.max(...nonEmpty.map((r) => r.length));
      for (let i = 0; i < maxLen; i++) if (i !== qi && i !== ai) wrongIdx.push(i);
      wrongIdx = wrongIdx.slice(0, 4);
    }
    data = nonEmpty.slice(1);
  }
  const list: ParsedQ[] = [];
  for (const r of data) {
    const prompt = String(r[qIdx] ?? '').trim();
    const answer = String(r[aIdx] ?? '').trim();
    if (!prompt || !answer) continue;
    const wrong: string[] = [];
    for (const i of wrongIdx) {
      const w = String(r[i] ?? '').trim();
      if (w && w !== answer && !wrong.includes(w)) wrong.push(w);
    }
    list.push({ prompt, answer, wrong });
  }
  return { list, total: nonEmpty.length - (data !== nonEmpty ? 1 : 0) };
}

function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQ = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQ) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else inQ = false;
      } else cell += ch;
    } else if (ch === '"') {
      inQ = true;
    } else if (ch === ',' || ch === ';' || ch === '\t') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      cell = '';
      rows.push(row);
      row = [];
    } else if (ch === '\r') {
      // ignore, handled by \n
    } else cell += ch;
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

async function readFileRows(file: File): Promise<unknown[][]> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.csv') || name.endsWith('.tsv') || name.endsWith('.txt') || file.type === 'text/csv' || file.type.startsWith('text/plain')) {
    const text = await file.text();
    return parseCSV(text);
  }
  const rows = await readXlsxFile(file);
  return rows as unknown as unknown[][];
}

export default function ImportModal({
  open,
  onClose,
  appendTo,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  appendTo?: { id: string; title: string } | null;
  onDone: (quiz: Quiz, imported: number) => void;
}) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<ParsedQ[] | null>(null);
  const [rawTotal, setRawTotal] = useState(0);
  const [title, setTitle] = useState('');
  const [qLang, setQLang] = useState<Lang>(lang);
  const [append, setAppend] = useState(false);
  const [busy, setBusy] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState('');
  const [drag, setDrag] = useState(false);

  const reset = useCallback(() => {
    setFileName('');
    setParsed(null);
    setRawTotal(0);
    setTitle('');
    setError('');
    setAppend(false);
    setBusy(false);
    setParsing(false);
    setDrag(false);
    if (fileRef.current) fileRef.current.value = '';
  }, []);

  const close = () => {
    reset();
    onClose();
  };

  const handleFile = async (file: File) => {
    setError('');
    setParsed(null);
    setParsing(true);
    setFileName(file.name);
    try {
      const rows = await readFileRows(file);
      const { list, total } = normalizeRows(rows);
      if (!list.length) {
        setError(t('quiz.importEmpty'));
        setParsing(false);
        return;
      }
      setParsed(list.slice(0, 400));
      setRawTotal(total);
      setTitle(file.name.replace(/\.[^.]+$/, '').replace(/^[._\-\s]+/, '').replace(/[_]+/g, ' ').trim().slice(0, 80) || 'Imported quiz');
      const joined = list.slice(0, 8).map((q) => q.prompt + ' ' + q.answer).join(' ');
      if (/[\u0600-\u06FF]/.test(joined)) setQLang('ar');
      else if (/[A-Za-z]/.test(joined)) setQLang('en');
    } catch {
      setError(t('quiz.importFailed'));
    } finally {
      setParsing(false);
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    const f = e.dataTransfer.files?.[0];
    if (f) void handleFile(f);
  };

  const downloadTemplate = async () => {
    try {
      const mod = await import('write-excel-file/browser');
      const write = (mod as any).default || mod;
      const head = (v: string) => ({ value: v, fontWeight: 'bold', type: String });
      const cell = (v: string) => ({ value: v, type: String });
      const data = [
        [head('Question'), head('Correct Answer'), head('Wrong Answer 1'), head('Wrong Answer 2'), head('Wrong Answer 3')],
        [cell('What is the capital of Japan?'), cell('Tokyo'), cell('Osaka'), cell('Kyoto'), cell('Seoul')],
        [cell('ما هي عاصمة المملكة العربية السعودية؟'), cell('الرياض'), cell('جدة'), cell('الدمام'), cell('مكة المكرمة')],
      ];
      await write(data, { fileName: 'maydan-question-template.xlsx' });
    } catch {
      setError(t('common.error'));
    }
  };

  const doImport = async () => {
    if (!parsed?.length) return;
    setBusy(true);
    setError('');
    try {
      const res = await api<{ quiz: Quiz; imported: number; skipped: number }>('/quizzes/import', {
        body: {
          title: title.trim() || fileName.replace(/\.[^.]+$/, '') || 'Imported quiz',
          language: qLang,
          questions: parsed,
          appendTo: append && appendTo ? appendTo.id : undefined,
        },
      });
      toast.push(t('quiz.importDone', { n: res.imported }), 'ok');
      const quiz = res.quiz;
      reset();
      onDone(quiz, res.imported);
    } catch {
      setError(t('common.error'));
    } finally {
      setBusy(false);
    }
  };

  const skipped = parsed ? Math.max(0, rawTotal - parsed.length) : 0;

  return (
    <Modal open={open} onClose={close} title={t('quiz.importTitle')} wide>
      <p className="muted">{t('quiz.importSub')}</p>
      {!parsed && (
        <>
          <div
            className={`dropzone ${drag ? 'drag' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={onDrop}
            onClick={() => fileRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') fileRef.current?.click();
            }}
          >
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xls,.csv,.tsv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFile(f);
              }}
            />
            {parsing ? (
              <>
                <Spinner size={26} />
                <strong>{t('quiz.importParsing')}</strong>
              </>
            ) : (
              <>
                <span className="drop-ico">⬆</span>
                <strong>{t('quiz.importDrop')}</strong>
                <span className="muted small">{t('quiz.importHint')}</span>
              </>
            )}
          </div>
          <div className="import-foot">
            <button className="btn btn-outline btn-sm" onClick={downloadTemplate} type="button">
              ⬇ {t('quiz.importTemplate')}
            </button>
          </div>
        </>
      )}
      {error && <div className="form-error">{error}</div>}
      {parsed && (
        <>
          <div className="import-summary">
            <span className="pill pill-mint">{t('quiz.importPreview', { n: parsed.length })}</span>
            {skipped > 0 && <span className="pill pill-amber">{t('quiz.importSkipped', { n: skipped })}</span>}
            <span className="muted small">{fileName}</span>
          </div>
          <div className="import-table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('common.question')}</th>
                  <th>{t('quiz.correctTag')}</th>
                  <th>{t('quiz.wrongTag')}</th>
                </tr>
              </thead>
              <tbody>
                {parsed.slice(0, 5).map((q, i) => (
                  <tr key={i}>
                    <td>{q.prompt}</td>
                    <td className="cell-correct">{q.answer}</td>
                    <td className="muted">{q.wrong.join(' · ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {parsed.length > 5 && <p className="tiny muted">{t('quiz.importMoreCols', { n: parsed.length })}</p>}
          <div className="import-fields">
            <label className="field">
              <span>{t('quiz.importName')}</span>
              <input value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label className="field">
              <span>{t('quiz.importLang')}</span>
              <select value={qLang} onChange={(e) => setQLang(e.target.value as Lang)}>
                <option value="en">{t('quiz.langEn')}</option>
                <option value="ar">{t('quiz.langAr')}</option>
              </select>
            </label>
            {appendTo && (
              <label className="check-row">
                <input type="checkbox" checked={append} onChange={(e) => setAppend(e.target.checked)} />
                <span>{t('quiz.importAppend')} — {appendTo.title}</span>
              </label>
            )}
          </div>
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={reset} type="button">
              {t('common.back')}
            </button>
            <button className="btn btn-primary" onClick={doImport} disabled={busy} type="button">
              {busy && <Spinner size={16} />}
              {t('quiz.importAction', { n: parsed.length })}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
