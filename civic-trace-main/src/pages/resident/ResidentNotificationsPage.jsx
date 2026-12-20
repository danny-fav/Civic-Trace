import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  Check,
  CheckCheck,
  ClipboardList,
  MessageSquare,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { DashboardLayout } from '../../components/DashboardLayout.jsx';
import { EmptyState, ErrorBanner, LoadingSkeleton } from '../../components/StateFeedback.jsx';
import { useAppState } from '../../context/AppStateContext.jsx';
import { notificationsApi } from '../../services/civicService.js';

const KIND_META = {
  status_change: { icon: RefreshCw, label: 'Status update' },
  comment: { icon: MessageSquare, label: 'Comment' },
  assignment: { icon: ClipboardList, label: 'Assignment' },
};

function formatTimestamp(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-NG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function ResidentNotificationsPage() {
  const { accessToken, unreadCount, refreshUnreadCount } = useAppState();

  const [tab, setTab] = useState('all');
  const [page, setPage] = useState(1);
  const [notifications, setNotifications] = useState([]);
  const [pagination, setPagination] = useState({
    count: 0,
    total_pages: 0,
    page: 1,
    page_size: 20,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [markingAll, setMarkingAll] = useState(false);

  const fetchNotifications = useCallback(async () => {
    if (!accessToken) {
      setNotifications([]);
      setError(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const params = { page };
      if (tab === 'unread') params.unread = 1;
      const data = await notificationsApi.list(params, accessToken);
      const results = Array.isArray(data?.results) ? data.results : [];
      setNotifications(results);
      setPagination({
        count: Number.isFinite(data?.count) ? data.count : results.length,
        total_pages: Number.isFinite(data?.total_pages) ? data.total_pages : 0,
        page: Number.isFinite(data?.page) ? data.page : page,
        page_size: Number.isFinite(data?.page_size) ? data.page_size : 20,
      });
    } catch (err) {
      setNotifications([]);
      setError(err.message || 'Unable to load notifications.');
      setPagination({ count: 0, total_pages: 0, page: 1, page_size: 20 });
    } finally {
      setIsLoading(false);
    }
  }, [accessToken, page, tab]);

  useEffect(() => {
    setPage(1);
  }, [accessToken, tab]);

  useEffect(() => {
    fetchNotifications();
  }, [fetchNotifications]);

  const handleMarkRead = async (notification) => {
    if (!accessToken || notification.is_read || busyId) return;
    setActionError(null);
    setBusyId(notification.id);
    try {
      const data = await notificationsApi.markRead(notification.id, accessToken);
      const updated = data?.notification || { ...notification, is_read: true };
      setNotifications((prev) =>
        tab === 'unread'
          ? prev.filter((item) => item.id !== notification.id)
          : prev.map((item) => (item.id === notification.id ? { ...item, ...updated } : item))
      );
      await refreshUnreadCount();
      if (tab === 'unread') {
        fetchNotifications();
      }
    } catch (err) {
      setActionError(err.message || 'Unable to mark notification as read.');
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkAllRead = async () => {
    if (!accessToken || markingAll) return;
    setActionError(null);
    setMarkingAll(true);
    try {
      await notificationsApi.markAllRead(accessToken);
      await refreshUnreadCount();
      if (tab === 'unread') {
        fetchNotifications();
      } else {
        setNotifications((prev) =>
          prev.map((item) => ({ ...item, is_read: true }))
        );
      }
    } catch (err) {
      setActionError(err.message || 'Unable to mark all notifications as read.');
    } finally {
      setMarkingAll(false);
    }
  };

  const goToPage = (next) => {
    setPage((prev) => Math.max(1, Math.min(next, pagination.total_pages || 1)));
  };

  const tabButtonClass = (id) =>
    `px-3 py-1.5 rounded text-sm font-medium transition-colors ${
      tab === id
        ? 'bg-[#102A43] text-white dark:bg-[#35B8A9] dark:text-[#101820]'
        : 'text-[#263746] dark:text-[#A6B4BF] hover:bg-[#F5F7F8] dark:hover:bg-[#101820]'
    }`;

  return (
    <DashboardLayout
      roleScope="resident"
      title="Notifications"
      subtitle="Updates on your reports, comments, and authority responses."
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Filter notifications"
          className="inline-flex p-1 rounded border border-[#E2E8F0] dark:border-[#30414D] bg-white dark:bg-[#192630] self-start"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'all'}
            onClick={() => setTab('all')}
            className={tabButtonClass('all')}
          >
            All
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'unread'}
            onClick={() => setTab('unread')}
            className={tabButtonClass('unread')}
          >
            Unread{unreadCount > 0 ? ` (${unreadCount})` : ''}
          </button>
        </div>

        <button
          type="button"
          onClick={handleMarkAllRead}
          disabled={markingAll || unreadCount === 0 || isLoading}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded border border-[#E2E8F0] dark:border-[#30414D] bg-white dark:bg-[#192630] text-xs sm:text-sm font-medium text-[#102A43] dark:text-[#F2F6F8] hover:border-[#168C83] dark:hover:border-[#35B8A9] disabled:opacity-50 disabled:cursor-not-allowed self-start sm:self-auto"
        >
          <CheckCheck className="w-4 h-4" aria-hidden="true" />
          <span>{markingAll ? 'Marking…' : 'Mark all as read'}</span>
        </button>
      </div>

      {actionError && (
        <div
          role="alert"
          className="text-sm text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 rounded-lg px-4 py-3"
        >
          {actionError}
        </div>
      )}

      {isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorBanner
          title="Unable to load notifications"
          message={error}
          onRetry={fetchNotifications}
        />
      ) : notifications.length === 0 ? (
        <EmptyState
          icon={Bell}
          title={tab === 'unread' ? 'No unread notifications' : 'No notifications yet'}
          description={
            tab === 'unread'
              ? 'You are all caught up. New updates about your reports will appear here.'
              : 'When an authority updates your report or someone comments on it, you will see it here.'
          }
        />
      ) : (
        <ul className="space-y-3">
          {notifications.map((notification) => {
            const meta = KIND_META[notification.kind] || {
              icon: Bell,
              label: 'Update',
            };
            const Icon = meta.icon;
            const isUnread = !notification.is_read;
            return (
              <li
                key={notification.id}
                className={`bg-white dark:bg-[#192630] border rounded-lg p-4 sm:p-5 ${
                  isUnread
                    ? 'border-[#168C83]/50 dark:border-[#35B8A9]/50'
                    : 'border-[#E2E8F0] dark:border-[#30414D]'
                }`}
              >
                <div className="flex items-start gap-3 sm:gap-4">
                  <span
                    aria-hidden="true"
                    className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                      isUnread
                        ? 'bg-[#168C83]/10 text-[#168C83] dark:bg-[#35B8A9]/15 dark:text-[#35B8A9]'
                        : 'bg-[#F5F7F8] dark:bg-[#101820] text-[#64748B] dark:text-[#A6B4BF]'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </span>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#64748B] dark:text-[#A6B4BF]">
                      <span className="font-medium">{meta.label}</span>
                      {notification.report_reference && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{notification.report_reference}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <time dateTime={notification.created_at}>
                        {formatTimestamp(notification.created_at)}
                      </time>
                      {isUnread && (
                        <span className="inline-flex items-center gap-1 text-[#168C83] dark:text-[#35B8A9] font-semibold">
                          <span
                            aria-hidden="true"
                            className="w-1.5 h-1.5 rounded-full bg-[#168C83] dark:bg-[#35B8A9]"
                          />
                          Unread
                        </span>
                      )}
                    </div>

                    <h2 className="text-sm sm:text-base font-semibold text-[#102A43] dark:text-[#F2F6F8] leading-snug break-words">
                      {notification.report_id ? (
                        <Link
                          to={`/reports/${notification.report_id}`}
                          className="hover:text-[#168C83] dark:hover:text-[#35B8A9] transition-colors"
                        >
                          {notification.title}
                        </Link>
                      ) : (
                        notification.title
                      )}
                    </h2>

                    {notification.body && (
                      <p className="text-sm text-[#263746] dark:text-[#A6B4BF] leading-relaxed break-words">
                        {notification.body}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-3 pt-1.5">
                      {notification.report_id && (
                        <Link
                          to={`/reports/${notification.report_id}`}
                          className="text-xs font-semibold text-[#168C83] dark:text-[#35B8A9] hover:underline"
                        >
                          View report
                        </Link>
                      )}
                      {isUnread && (
                        <button
                          type="button"
                          onClick={() => handleMarkRead(notification)}
                          disabled={busyId === notification.id}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#263746] dark:text-[#A6B4BF] hover:text-[#168C83] dark:hover:text-[#35B8A9] disabled:opacity-50"
                        >
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            {busyId === notification.id ? 'Marking…' : 'Mark as read'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {!isLoading && !error && pagination.total_pages > 1 && (
        <div className="flex items-center justify-between gap-3 pt-1">
          <button
            type="button"
            onClick={() => goToPage(pagination.page - 1)}
            disabled={pagination.page <= 1}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded border border-[#E2E8F0] dark:border-[#30414D] bg-white dark:bg-[#192630] text-xs font-medium text-[#102A43] dark:text-[#F2F6F8] disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            Previous
          </button>
          <span className="text-xs text-[#64748B] dark:text-[#A6B4BF] tabular-nums">
            Page {pagination.page} of {pagination.total_pages}
          </span>
          <button
            type="button"
            onClick={() => goToPage(pagination.page + 1)}
            disabled={pagination.page >= pagination.total_pages}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded border border-[#E2E8F0] dark:border-[#30414D] bg-white dark:bg-[#192630] text-xs font-medium text-[#102A43] dark:text-[#F2F6F8] disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Next
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </DashboardLayout>
  );
}
