import { Bell } from 'lucide-react';
import { DashboardLayout } from '../../components/DashboardLayout.jsx';
import { EmptyState } from '../../components/StateFeedback.jsx';

export function ResidentNotificationsPage() {
  return (
    <DashboardLayout
      roleScope="resident"
      title="Notifications"
      subtitle="Notifications are not yet connected to a live service."
    >
      <EmptyState
        icon={Bell}
        title="No notifications available"
        description="Notification updates are not yet available. Report status changes appear on your dashboard."
      />
    </DashboardLayout>
  );
}
