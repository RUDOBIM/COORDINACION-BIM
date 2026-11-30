import React, { useState } from 'react';
import { ClashComment, ClashResult, ClashStatus } from '../types';
import { getCurrentUserName } from '../platform/session';
import { MessageSquare, User, Calendar, Send, PlusCircle, CheckCircle2 } from 'lucide-react';

interface CommentsPanelProps {
  clash: ClashResult | null;
  onAddComment: (clashId: string, comment: ClashComment) => void;
}

export const CommentsPanel: React.FC<CommentsPanelProps> = ({ clash, onAddComment }) => {
  const [newComment, setNewComment] = useState('');
  const [authorName, setAuthorName] = useState(getCurrentUserName() || 'BIM Coordinator');

  if (!clash) {
    return (
      <div className="bg-white rounded-lg border border-slate-200 p-8 text-center text-slate-400">
        <MessageSquare className="w-8 h-8 mx-auto mb-2 text-slate-300" />
        <p className="text-sm font-medium">Select a clash to view or add coordination comments</p>
      </div>
    );
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newComment.trim()) return;

    const comment: ClashComment = {
      id: `comm-${Date.now()}`,
      author: authorName.trim() || 'BIM Engineer',
      date: new Date().toLocaleString('en-US', {
        month: 'numeric',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      }),
      body: newComment.trim(),
    };

    onAddComment(clash.id, comment);
    setNewComment('');
  };

  return (
    <div className="bg-white rounded-lg border border-slate-300 p-4 shadow-sm flex flex-col gap-3">
      <div className="flex items-center justify-between pb-2 border-b border-slate-200">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-blue-600" />
          <h3 className="font-bold text-slate-800 text-sm">
            Coordination Remarks & History for {clash.name}
          </h3>
        </div>
        <span className="text-xs text-slate-500 font-mono">
          {clash.comments?.length || 0} comment(s)
        </span>
      </div>

      {/* List of comments */}
      <div className="space-y-2.5 max-h-52 overflow-y-auto pr-1">
        {clash.comments && clash.comments.length > 0 ? (
          clash.comments.map((comm) => (
            <div
              key={comm.id}
              className="bg-slate-50 border border-slate-200 rounded-md p-2.5 text-xs text-slate-700 space-y-1"
            >
              <div className="flex items-center justify-between font-semibold text-slate-800">
                <div className="flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-slate-500" />
                  <span>{comm.author}</span>
                </div>
                <div className="flex items-center gap-1 text-[11px] text-slate-500 font-normal">
                  <Calendar className="w-3 h-3" />
                  <span>{comm.date}</span>
                </div>
              </div>
              <p className="text-slate-600 leading-relaxed pl-5">{comm.body}</p>
            </div>
          ))
        ) : (
          <div className="text-center py-4 text-slate-400 text-xs italic">
            No remarks logged for this conflict yet.
          </div>
        )}
      </div>

      {/* Add comment form */}
      <form onSubmit={handleSubmit} className="pt-2 border-t border-slate-200 flex flex-col gap-2">
        <div className="flex gap-2">
          <input
            type="text"
            placeholder="Your Name / Discipline..."
            value={authorName}
            onChange={(e) => setAuthorName(e.target.value)}
            className="w-1/3 text-xs px-2.5 py-1.5 border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white"
          />
          <input
            type="text"
            placeholder="Add a coordination note or action plan..."
            value={newComment}
            onChange={(e) => setNewComment(e.target.value)}
            className="flex-1 text-xs px-2.5 py-1.5 border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white"
          />
          <button
            type="submit"
            disabled={!newComment.trim()}
            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded text-xs font-semibold flex items-center gap-1 transition shadow-sm"
          >
            <Send className="w-3 h-3" />
            <span>Post</span>
          </button>
        </div>
      </form>
    </div>
  );
};
