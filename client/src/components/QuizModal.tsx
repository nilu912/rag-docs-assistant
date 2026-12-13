import React, { useCallback, useEffect, useState } from "react";
import { generateDocumentQuiz } from "../api/client.js";
import type { QuizQuestion } from "../types.js";

interface Props {
  sourceFile: string | null;
  onClose: () => void;
}

export const QuizModal: React.FC<Props> = ({ sourceFile, onClose }) => {
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [finished, setFinished] = useState(false);

  const loadQuiz = useCallback(async (file: string) => {
    setLoading(true);
    setError(null);
    setQuestions([]);
    setCurrentIndex(0);
    setSelectedOption(null);
    setScore(0);
    setFinished(false);

    try {
      const res = await generateDocumentQuiz(file);
      setQuestions(res.questions);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to generate quiz."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (sourceFile) {
      void loadQuiz(sourceFile);
    }
  }, [sourceFile, loadQuiz]);

  if (!sourceFile) return null;

  const current = questions[currentIndex];
  const progressPct =
    questions.length > 0
      ? Math.round(((currentIndex + (finished ? 1 : 0)) / questions.length) * 100)
      : 0;

  const handleChoose = (optIdx: number) => {
    if (selectedOption !== null || !current) return;
    setSelectedOption(optIdx);
    if (optIdx === current.correctIndex) {
      setScore((s) => s + 1);
    }
  };

  const handleNext = () => {
    if (currentIndex + 1 >= questions.length) {
      setFinished(true);
    } else {
      setCurrentIndex((i) => i + 1);
      setSelectedOption(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-up"
      role="dialog"
      aria-modal="true"
      aria-label={`Interactive quiz for ${sourceFile}`}
    >
      <div className="w-full max-w-2xl rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-800 bg-slate-950/60">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                STUDY QUIZ
              </span>
              <h2 className="text-sm sm:text-base font-semibold text-white truncate">
                {sourceFile}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close quiz"
            className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800"
          >
            ✕
          </button>
        </div>

        {/* Content */}
        <div className="p-5 sm:p-6">
          {loading ? (
            <div className="py-12 text-center space-y-3">
              <div className="mx-auto h-10 w-10 rounded-full border-2 border-emerald-400 border-t-transparent animate-spin" />
              <p className="text-sm text-slate-300 font-medium">
                Generating interactive quiz from document…
              </p>
              <p className="text-xs text-slate-500">
                Analyzing indexed chunks with the active LLM provider
              </p>
            </div>
          ) : error ? (
            <div className="space-y-4">
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-4 text-sm text-rose-200">
                {error}
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => loadQuiz(sourceFile)}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                >
                  Retry
                </button>
              </div>
            </div>
          ) : finished ? (
            <div className="py-6 text-center space-y-4 animate-fade-up">
              <div className="mx-auto h-16 w-16 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-2xl font-bold text-emerald-300">
                {Math.round((score / Math.max(1, questions.length)) * 100)}%
              </div>
              <div>
                <h3 className="text-lg font-semibold text-white">
                  Quiz Complete!
                </h3>
                <p className="text-sm text-slate-400 mt-1">
                  You answered{" "}
                  <span className="text-emerald-300 font-semibold">{score}</span>{" "}
                  out of {questions.length} questions correctly.
                </p>
              </div>
              <div className="flex items-center justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setCurrentIndex(0);
                    setSelectedOption(null);
                    setScore(0);
                    setFinished(false);
                  }}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium"
                >
                  Retry Same Quiz
                </button>
                <button
                  type="button"
                  onClick={() => loadQuiz(sourceFile)}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 text-white text-xs font-semibold"
                >
                  Generate New Questions
                </button>
              </div>
            </div>
          ) : current ? (
            <div className="space-y-4">
              {/* Progress */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>
                    Question {currentIndex + 1} of {questions.length}
                  </span>
                  <span className="text-emerald-300 font-medium">
                    Score: {score}
                  </span>
                </div>
                <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-300"
                    style={{ width: `${Math.max(10, progressPct)}%` }}
                  />
                </div>
              </div>

              <h3 className="text-base font-semibold text-white leading-snug">
                {current.question}
              </h3>

              <div className="space-y-2">
                {current.options.map((opt, idx) => {
                  const answered = selectedOption !== null;
                  const isCorrect = idx === current.correctIndex;
                  const isSelected = idx === selectedOption;

                  let style =
                    "bg-slate-950/70 border-slate-800 hover:border-indigo-500/60 text-slate-200";
                  if (answered) {
                    if (isCorrect) {
                      style =
                        "bg-emerald-500/15 border-emerald-500/60 text-emerald-100";
                    } else if (isSelected) {
                      style = "bg-rose-500/15 border-rose-500/60 text-rose-100";
                    } else {
                      style = "bg-slate-950/40 border-slate-800/60 text-slate-500";
                    }
                  }

                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={answered}
                      onClick={() => handleChoose(idx)}
                      className={`w-full text-left rounded-xl border px-4 py-3 text-sm transition-all flex items-start gap-3 ${style}`}
                    >
                      <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-slate-800/80 text-slate-300 flex-shrink-0">
                        {String.fromCharCode(65 + idx)}
                      </span>
                      <span className="leading-snug">{opt}</span>
                    </button>
                  );
                })}
              </div>

              {selectedOption !== null && (
                <div className="rounded-xl bg-slate-950 border border-slate-800 p-3.5 space-y-2 animate-fade-up">
                  <p className="text-xs font-semibold text-slate-300">
                    {selectedOption === current.correctIndex
                      ? "✓ Correct!"
                      : "✕ Not quite"}
                  </p>
                  {current.explanation && (
                    <p className="text-xs text-slate-400 leading-relaxed">
                      {current.explanation}
                    </p>
                  )}
                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      onClick={handleNext}
                      className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
                    >
                      {currentIndex + 1 >= questions.length
                        ? "See Results"
                        : "Next Question →"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};
