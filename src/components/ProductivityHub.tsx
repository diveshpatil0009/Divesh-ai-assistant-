import { useState } from 'react';
import type { FormEvent } from 'react';
import {
  Bell,
  BookOpen,
  Calendar,
  CheckCircle2,
  Circle,
  FileText,
  Loader2,
  Plus,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  Conversation,
  ProductivityNote,
  ProductivityTask,
} from '../types/voice';
import { MarkdownRenderer } from './MarkdownRenderer';

interface ProductivityHubProps {
  notes: ProductivityNote[];
  tasks: ProductivityTask[];
  activeConversation: Conversation | null;
  onAddNote: (title: string, body: string) => void;
  onUpdateNote: (id: string, title: string, body: string) => void;
  onDeleteNote: (id: string) => void;
  onAddTask: (task: Omit<ProductivityTask, 'id' | 'createdAt' | 'completed'>) => void;
  onToggleTask: (id: string) => void;
  onDeleteTask: (id: string) => void;
  onAskAiWithPrompt: (prompt: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}

export function ProductivityHub({
  notes,
  tasks,
  activeConversation,
  onAddNote,
  onUpdateNote,
  onDeleteNote,
  onAddTask,
  onToggleTask,
  onDeleteTask,
  onAskAiWithPrompt,
  onNotify,
}: ProductivityHubProps) {
  const [subTab, setSubTab] = useState<'tasks' | 'notes' | 'summary'>('tasks');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskCategory, setTaskCategory] = useState<'daily' | 'study' | 'work'>('daily');
  const [taskPriority, setTaskPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [taskReminder, setTaskReminder] = useState('');
  const [taskFilter, setTaskFilter] = useState<'all' | 'daily' | 'study' | 'work'>('all');

  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(notes[0]?.id ?? null);
  const [noteTitle, setNoteTitle] = useState(notes[0]?.title ?? '');
  const [noteBody, setNoteBody] = useState(notes[0]?.body ?? '');

  const [summaryText, setSummaryText] = useState('');
  const [isSummarizing, setIsSummarizing] = useState(false);

  const handleTaskSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = taskTitle.trim();
    if (!trimmed) return;
    onAddTask({
      title: trimmed,
      category: taskCategory,
      priority: taskPriority,
      reminderTime: taskReminder || undefined,
    });
    setTaskTitle('');
    setTaskReminder('');
    onNotify('Task added to planner.');
  };

  const handleSelectNote = (note: ProductivityNote) => {
    setSelectedNoteId(note.id);
    setNoteTitle(note.title);
    setNoteBody(note.body);
  };

  const handleCreateNewNote = () => {
    const title = 'Untitled Note';
    onAddNote(title, '');
    setSelectedNoteId(null);
    setNoteTitle(title);
    setNoteBody('');
  };

  const handleSaveNote = () => {
    const cleanTitle = noteTitle.trim() || 'Untitled Note';
    if (selectedNoteId && notes.some((n) => n.id === selectedNoteId)) {
      onUpdateNote(selectedNoteId, cleanTitle, noteBody);
      onNotify('Note updated.');
    } else {
      onAddNote(cleanTitle, noteBody);
      onNotify('Note saved.');
    }
  };

  const handleGenerateSummary = async () => {
    if (!activeConversation || activeConversation.messages.length === 0) {
      onNotify('Start a conversation first to generate a summary.', 'error');
      return;
    }
    setIsSummarizing(true);
    try {
      const res = await fetch('/api/chat/summarize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: activeConversation.messages.map((m) => ({
            role: m.role,
            content: m.content,
          })),
        }),
      });
      const data = (await res.json()) as { summary?: string; error?: string };
      if (!res.ok || !data.summary) {
        throw new Error(data.error || 'Unable to generate summary.');
      }
      setSummaryText(data.summary);
      onNotify('Conversation summary ready.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Summary failed.', 'error');
    } finally {
      setIsSummarizing(false);
    }
  };

  const visibleTasks =
    taskFilter === 'all' ? tasks : tasks.filter((t) => t.category === taskFilter);

  return (
    <div className="flex-1 min-h-0 flex flex-col px-5 sm:px-8 py-6 overflow-y-auto cadence-scroll">
      <div className="max-w-5xl w-full mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-cyan-400/15 pb-4">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-semibold text-white">
              Productivity Command
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              Daily tasks, study planning, notes, timed reminders, and AI conversation summaries.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#081224] border border-cyan-400/20">
            <button
              type="button"
              onClick={() => setSubTab('tasks')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                subTab === 'tasks'
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/30'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Tasks & Planner ({tasks.filter((t) => !t.completed).length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('notes')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                subTab === 'notes'
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/30'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Notes ({notes.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('summary')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                subTab === 'summary'
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/30'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Summaries
            </button>
          </div>
        </div>

        {/* TASKS, DAILY & STUDY PLANNER */}
        {subTab === 'tasks' && (
          <div className="space-y-6">
            <form
              onSubmit={handleTaskSubmit}
              className="hud-surface rounded-xl p-4 sm:p-5 space-y-3"
            >
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="text"
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="Add a task, study milestone, or reminder..."
                  className="flex-1 rounded-lg bg-[#040A17] border border-cyan-400/20 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/60"
                />
                <button
                  type="submit"
                  disabled={!taskTitle.trim()}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-[#030712] text-xs font-semibold transition-colors disabled:opacity-40 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add task</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs">
                <label className="inline-flex items-center gap-2 text-slate-400">
                  <span>Category</span>
                  <select
                    value={taskCategory}
                    onChange={(e) =>
                      setTaskCategory(e.target.value as 'daily' | 'study' | 'work')
                    }
                    className="rounded-md bg-[#040A17] border border-cyan-400/20 px-2.5 py-1.5 text-slate-200 focus:outline-none"
                  >
                    <option value="daily">Daily Plan</option>
                    <option value="study">Study Plan</option>
                    <option value="work">Work</option>
                  </select>
                </label>

                <label className="inline-flex items-center gap-2 text-slate-400">
                  <span>Priority</span>
                  <select
                    value={taskPriority}
                    onChange={(e) =>
                      setTaskPriority(e.target.value as 'low' | 'medium' | 'high')
                    }
                    className="rounded-md bg-[#040A17] border border-cyan-400/20 px-2.5 py-1.5 text-slate-200 focus:outline-none"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                  </select>
                </label>

                <label className="inline-flex items-center gap-2 text-slate-400">
                  <Bell className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Reminder</span>
                  <input
                    type="time"
                    value={taskReminder}
                    onChange={(e) => setTaskReminder(e.target.value)}
                    className="rounded-md bg-[#040A17] border border-cyan-400/20 px-2.5 py-1 text-slate-200 font-mono focus:outline-none"
                  />
                </label>

                <button
                  type="button"
                  onClick={() =>
                    onAskAiWithPrompt(
                      `Build a structured, realistic daily and study schedule based on my current tasks: ${
                        tasks.length > 0
                          ? tasks.map((t) => `${t.title} (${t.category}, ${t.priority})`).join('; ')
                          : 'deep focus work, studying AI engineering, exercise, and review'
                      }.`,
                    )
                  }
                  className="ml-auto inline-flex items-center gap-1.5 text-xs font-medium text-cyan-300 hover:text-cyan-200 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Ask DIVESH AI to plan my day</span>
                </button>
              </div>
            </form>

            <div className="flex items-center gap-2 text-xs">
              {(['all', 'daily', 'study', 'work'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setTaskFilter(cat)}
                  className={`px-3 py-1.5 rounded-md capitalize transition-colors cursor-pointer ${
                    taskFilter === cat
                      ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/30'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {cat === 'all' ? 'All items' : cat}
                </button>
              ))}
            </div>

            {visibleTasks.length === 0 ? (
              <div className="hud-surface rounded-xl p-10 text-center">
                <Calendar className="w-7 h-7 mx-auto text-cyan-400/70 mb-2" />
                <p className="text-sm font-medium text-slate-200">No tasks in this view</p>
                <p className="mt-1 text-xs text-slate-400">
                  Add a daily goal, study milestone, or timed reminder above.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-cyan-400/10 hud-surface rounded-xl overflow-hidden">
                {visibleTasks.map((task) => (
                  <li
                    key={task.id}
                    className="flex items-center justify-between gap-4 px-4 py-3.5 hover:bg-cyan-400/[0.03] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => onToggleTask(task.id)}
                      className="flex items-start gap-3 text-left flex-1 min-w-0 cursor-pointer"
                    >
                      {task.completed ? (
                        <CheckCircle2 className="w-4 h-4 mt-0.5 text-emerald-400 shrink-0" />
                      ) : (
                        <Circle className="w-4 h-4 mt-0.5 text-slate-500 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p
                          className={`text-sm ${
                            task.completed ? 'line-through text-slate-500' : 'text-slate-100'
                          }`}
                        >
                          {task.title}
                        </p>
                        <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-400">
                          <span className="capitalize">{task.category}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              task.priority === 'high'
                                ? 'text-amber-300'
                                : task.priority === 'medium'
                                  ? 'text-cyan-300'
                                  : 'text-slate-400'
                            }
                          >
                            {task.priority} priority
                          </span>
                          {task.reminderTime && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums text-cyan-300">
                                Reminder {task.reminderTime}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteTask(task.id)}
                      aria-label={`Delete task ${task.title}`}
                      className="p-1.5 text-slate-500 hover:text-red-400 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* NOTES */}
        {subTab === 'notes' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="hud-surface rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-300">Saved notes</span>
                <button
                  type="button"
                  onClick={handleCreateNewNote}
                  className="inline-flex items-center gap-1 text-xs font-medium text-cyan-300 hover:text-cyan-200 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>New note</span>
                </button>
              </div>
              {notes.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">
                  No notes yet. Write study notes, meeting logs, or ideas on the right.
                </p>
              ) : (
                <div className="divide-y divide-cyan-400/10">
                  {notes.map((n) => (
                    <div
                      key={n.id}
                      className={`flex items-center justify-between gap-2 py-2.5 px-2 rounded-md ${
                        selectedNoteId === n.id ? 'bg-cyan-500/10' : ''
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleSelectNote(n)}
                        className="flex-1 min-w-0 text-left cursor-pointer"
                      >
                        <p className="text-sm font-medium text-slate-100 truncate">{n.title}</p>
                        <p className="text-[11px] text-slate-400 truncate mt-0.5">
                          {n.body || 'Empty note'}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteNote(n.id);
                          if (selectedNoteId === n.id) {
                            setSelectedNoteId(null);
                            setNoteTitle('');
                            setNoteBody('');
                          }
                        }}
                        aria-label={`Delete note ${n.title}`}
                        className="p-1 text-slate-500 hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="lg:col-span-2 hud-surface rounded-xl p-5 flex flex-col gap-3">
              <input
                type="text"
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                placeholder="Note title..."
                className="w-full bg-transparent border-b border-cyan-400/15 pb-2 text-base font-semibold text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/50"
              />
              <textarea
                rows={10}
                value={noteBody}
                onChange={(e) => setNoteBody(e.target.value)}
                placeholder="Capture study notes, outlines, project specs, or ideas..."
                className="w-full flex-1 bg-[#040A17] rounded-lg border border-cyan-400/15 p-3.5 text-sm leading-relaxed text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/50 resize-y"
              />
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  disabled={!noteBody.trim()}
                  onClick={() =>
                    onAskAiWithPrompt(
                      `Turn the following note titled "${noteTitle || 'Untitled'}" into a clear study plan and concise action summary:\n\n${noteBody}`,
                    )
                  }
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-cyan-300 hover:text-cyan-200 disabled:opacity-35 cursor-pointer"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>Generate study plan with DIVESH AI</span>
                </button>

                <button
                  type="button"
                  onClick={handleSaveNote}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-[#030712] text-xs font-semibold transition-colors cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Save note</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* CONVERSATION SUMMARIES */}
        {subTab === 'summary' && (
          <div className="hud-surface rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-white">Conversation Summary</h2>
                <p className="text-xs text-slate-400 mt-1">
                  Active chat: {activeConversation?.title || 'None selected'} ·{' '}
                  {activeConversation?.messages.length ?? 0} messages
                </p>
              </div>
              <button
                type="button"
                disabled={isSummarizing || !activeConversation || activeConversation.messages.length === 0}
                onClick={() => void handleGenerateSummary()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-[#030712] text-xs font-semibold transition-colors disabled:opacity-40 whitespace-nowrap cursor-pointer"
              >
                {isSummarizing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>{isSummarizing ? 'Summarizing…' : 'Summarize active conversation'}</span>
              </button>
            </div>

            {summaryText ? (
              <div className="pt-4 border-t border-cyan-400/15 space-y-4">
                <MarkdownRenderer content={summaryText} />
                <button
                  type="button"
                  onClick={() => {
                    onAddNote(
                      `Summary: ${activeConversation?.title || 'Conversation'}`,
                      summaryText,
                    );
                    onNotify('Summary saved to Notes.');
                  }}
                  className="px-3.5 py-1.5 rounded-lg border border-cyan-400/30 text-xs font-medium text-cyan-200 hover:bg-cyan-500/10 transition-colors cursor-pointer"
                >
                  Save summary to Notes
                </button>
              </div>
            ) : (
              <p className="text-sm text-slate-400 py-8 text-center">
                Click the button above to distill your active conversation into an executive overview, key takeaways, and next steps.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
