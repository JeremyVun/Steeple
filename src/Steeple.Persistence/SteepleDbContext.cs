using Microsoft.EntityFrameworkCore;

namespace Steeple.Persistence;
/// <summary>
/// EF Core unit-of-work / persistence context for Steeple. Maps the discovery aggregate
/// (venues, rooms, photos), the applications/notifications aggregate (venue managers,
/// applications, their message threads, the notifications inbox, and push devices), and the
/// analytics event log to Postgres.
/// </summary>
public class SteepleDbContext : DbContext
{
    /// <summary>Creates the context with the supplied options (connection, provider, etc.).</summary>
    public SteepleDbContext(DbContextOptions<SteepleDbContext> options)
        : base(options)
    {
    }

    /// <summary>Venues (sites that own bookable rooms).</summary>
    public DbSet<Venue> Venues => Set<Venue>();

    /// <summary>Bookable rooms/halls within venues.</summary>
    public DbSet<Room> Rooms => Set<Room>();

    /// <summary>Photos associated with rooms.</summary>
    public DbSet<RoomPhoto> RoomPhotos => Set<RoomPhoto>();

    /// <summary>Persisted analytics events.</summary>
    public DbSet<AnalyticsEvent> AnalyticsEvents => Set<AnalyticsEvent>();

    /// <summary>Consumer accounts (organizers and providers — SSO only).</summary>
    public DbSet<User> Users => Set<User>();

    /// <summary>SSO provider identities resolving to users.</summary>
    public DbSet<UserLogin> UserLogins => Set<UserLogin>();

    /// <summary>Rotating, hashed refresh tokens (one family per sign-in).</summary>
    public DbSet<RefreshToken> RefreshTokens => Set<RefreshToken>();

    /// <summary>Per-version ToS/Privacy acceptance records.</summary>
    public DbSet<UserAgreement> UserAgreements => Set<UserAgreement>();

    /// <summary>Venue-manager authorization links (who may act for a venue).</summary>
    public DbSet<VenueManager> VenueManagers => Set<VenueManager>();

    /// <summary>Host-submitted venue ownership / lease-authority verification requests.</summary>
    public DbSet<VenueVerificationRequest> VenueVerificationRequests => Set<VenueVerificationRequest>();

    /// <summary>Document metadata attached to venue verification requests.</summary>
    public DbSet<VenueVerificationDocument> VenueVerificationDocuments => Set<VenueVerificationDocument>();

    /// <summary>Organizer applications for a room's proposed schedule.</summary>
    public DbSet<Application> Applications => Set<Application>();

    /// <summary>Ask/answer messages on an application's thread.</summary>
    public DbSet<ApplicationMessage> ApplicationMessages => Set<ApplicationMessage>();

    /// <summary>The notifications inbox (inbox = truth).</summary>
    public DbSet<Notification> Notifications => Set<Notification>();

    /// <summary>Durable email/push delivery work written with notification inbox rows.</summary>
    public DbSet<NotificationOutbox> NotificationOutbox => Set<NotificationOutbox>();

    /// <summary>FCM push registrations.</summary>
    public DbSet<Device> Devices => Set<Device>();

    /// <summary>Confirmed bookings created by approving applications.</summary>
    public DbSet<Booking> Bookings => Set<Booking>();

    /// <summary>Materialized UTC occurrences protected by the exclusion constraint.</summary>
    public DbSet<BookingOccurrence> BookingOccurrences => Set<BookingOccurrence>();

    /// <summary>Sent-ledger for upcoming-booking reminders (one row per occurrence + kind).</summary>
    public DbSet<BookingReminder> BookingReminders => Set<BookingReminder>();

    /// <summary>Immutable two-way booking ratings.</summary>
    public DbSet<Rating> Ratings => Set<Rating>();

    /// <summary>Weekly open windows rooms advertise (venue-local, advisory).</summary>
    public DbSet<RoomOpenHours> RoomOpenHours => Set<RoomOpenHours>();

    /// <summary>Whole dates rooms are closed regardless of open hours.</summary>
    public DbSet<RoomBlackoutDate> RoomBlackoutDates => Set<RoomBlackoutDate>();

    /// <summary>Host counter-offers proposed on pending applications.</summary>
    public DbSet<ApplicationCounterOffer> ApplicationCounterOffers => Set<ApplicationCounterOffer>();

    /// <summary>Payout-side onboarding state per venue (Payments module).</summary>
    public DbSet<VenuePaymentAccount> VenuePaymentAccounts => Set<VenuePaymentAccount>();

    /// <summary>Verified payment-provider event replay ledger.</summary>
    public DbSet<PaymentWebhookEvent> PaymentWebhookEvents => Set<PaymentWebhookEvent>();

    /// <summary>Charge/refund attempts on booking occurrences (Payments module).</summary>
    public DbSet<Payment> Payments => Set<Payment>();

    /// <summary>Spent <c>Idempotency-Key</c> values for create endpoints that honor them.</summary>
    public DbSet<IdempotencyRecord> IdempotencyRecords => Set<IdempotencyRecord>();

    /// <summary>Employers on the job board (one owner's use of one name).</summary>
    public DbSet<JobOrganization> JobOrganizations => Set<JobOrganization>();

    /// <summary>Towns that have had a role, geocoded once.</summary>
    public DbSet<JobPlace> JobPlaces => Set<JobPlace>();

    /// <summary>Job-board roles.</summary>
    public DbSet<Job> Jobs => Set<Job>();

    /// <summary>Applications to job-board roles; each owns one stored résumé.</summary>
    public DbSet<JobApplication> JobApplications => Set<JobApplication>();

    /// <inheritdoc />
    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(SteepleDbContext).Assembly);
    }
}
