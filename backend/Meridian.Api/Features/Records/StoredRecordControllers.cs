using Meridian.Api.Features.Crm;
using Meridian.Api.Infrastructure.Supabase;
using Microsoft.AspNetCore.Mvc;

namespace Meridian.Api.Features.Records;

/// <summary>Standard CRUD for a <see cref="StoredRecord"/> table; each user sees only their own rows (RLS).</summary>
public abstract class StoredRecordsController(SupabaseRestClient db) : CrmControllerBase<StoredRecord>(db)
{
    protected override IReadOnlyList<string> SearchColumns { get; } = [];

    protected override IReadOnlyDictionary<string, string> FilterColumns { get; } = new Dictionary<string, string>();

    protected override IReadOnlyDictionary<string, string> SortColumns { get; } = new Dictionary<string, string>
    {
        ["createdAt"] = "created_at",
        ["updatedAt"] = "updated_at",
    };
}

[Route("api/customer-segments")]
public sealed class CustomerSegmentsController(SupabaseRestClient db) : StoredRecordsController(db)
{
    protected override string Table => "customer_segments";
    protected override string IdPrefix => "seg";
}

[Route("api/activities")]
public sealed class ActivitiesController(SupabaseRestClient db) : StoredRecordsController(db)
{
    protected override string Table => "activities";
    protected override string IdPrefix => "act";
}

[Route("api/communications")]
public sealed class CommunicationsController(SupabaseRestClient db) : StoredRecordsController(db)
{
    protected override string Table => "communications";
    protected override string IdPrefix => "comm";
}

[Route("api/email-groups")]
public sealed class EmailGroupsController(SupabaseRestClient db) : StoredRecordsController(db)
{
    protected override string Table => "email_groups";
    protected override string IdPrefix => "grp";
}

[Route("api/email-clients")]
public sealed class EmailClientsController(SupabaseRestClient db) : StoredRecordsController(db)
{
    protected override string Table => "email_clients";
    protected override string IdPrefix => "bec";
}

[Route("api/call-log")]
public sealed class CallLogController(SupabaseRestClient db) : StoredRecordsController(db)
{
    protected override string Table => "call_log";
    protected override string IdPrefix => "call";
}

[Route("api/quotations")]
public sealed class QuotationsController(SupabaseRestClient db) : StoredRecordsController(db)
{
    protected override string Table => "quotations";
    protected override string IdPrefix => "quote";
}

[Route("api/purchase-orders")]
public sealed class PurchaseOrdersController(SupabaseRestClient db) : StoredRecordsController(db)
{
    protected override string Table => "purchase_orders";
    protected override string IdPrefix => "po";
}

[Route("api/projects")]
public sealed class ProjectsController(SupabaseRestClient db) : StoredRecordsController(db)
{
    protected override string Table => "projects";
    protected override string IdPrefix => "proj";
}

[Route("api/team-members")]
public sealed class TeamMembersController(SupabaseRestClient db) : StoredRecordsController(db)
{
    protected override string Table => "team_members";
    protected override string IdPrefix => "tm";
}

[Route("api/timesheets")]
public sealed class TimesheetsController(SupabaseRestClient db) : StoredRecordsController(db)
{
    protected override string Table => "timesheets";
    protected override string IdPrefix => "ts";
}

[Route("api/attendance")]
public sealed class AttendanceController(SupabaseRestClient db) : StoredRecordsController(db)
{
    protected override string Table => "attendance";
    protected override string IdPrefix => "att";
}

[Route("api/daily-tasks")]
public sealed class DailyTasksController(SupabaseRestClient db) : StoredRecordsController(db)
{
    protected override string Table => "daily_tasks";
    protected override string IdPrefix => "dt";
}

[Route("api/captured-leads")]
public sealed class CapturedLeadsController(SupabaseRestClient db) : StoredRecordsController(db)
{
    protected override string Table => "captured_leads";
    protected override string IdPrefix => "cl";
}

[Route("api/reminders")]
public sealed class RemindersController(SupabaseRestClient db) : StoredRecordsController(db)
{
    protected override string Table => "reminders";
    protected override string IdPrefix => "rem";
}

[Route("api/work-schedules")]
public sealed class WorkSchedulesController(SupabaseRestClient db) : StoredRecordsController(db)
{
    protected override string Table => "work_schedules";
    protected override string IdPrefix => "ws";
}

[Route("api/leave-requests")]
public sealed class LeaveRequestsController(SupabaseRestClient db) : StoredRecordsController(db)
{
    protected override string Table => "leave_requests";
    protected override string IdPrefix => "lv";
}

[Route("api/daily-reports")]
public sealed class DailyReportsController(SupabaseRestClient db) : StoredRecordsController(db)
{
    protected override string Table => "daily_reports";
    protected override string IdPrefix => "dr";
}

[Route("api/calendar-events")]
public sealed class CalendarEventsController(SupabaseRestClient db) : StoredRecordsController(db)
{
    protected override string Table => "calendar_events";
    protected override string IdPrefix => "evt";
}

[Route("api/chat-conversations")]
public sealed class ChatConversationsController(SupabaseRestClient db) : StoredRecordsController(db)
{
    protected override string Table => "chat_conversations";
    protected override string IdPrefix => "chat";
}

[Route("api/chat-messages")]
public sealed class ChatMessagesController(SupabaseRestClient db) : StoredRecordsController(db)
{
    protected override string Table => "chat_messages";
    protected override string IdPrefix => "msg";
}
