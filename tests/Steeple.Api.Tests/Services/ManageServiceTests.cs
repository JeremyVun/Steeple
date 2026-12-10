using Microsoft.Extensions.Options;

namespace Steeple.Api.Tests.Services;
/// <summary>
/// Unit tests for <see cref="ManageService"/>: the publish moderation gate (never-approved rooms
/// join the Admin queue; previously-approved rooms relist directly), publish-request withdrawal,
/// the unpublish-blocked-by-bookings guard, and venue geocoding
/// (SYSTEM_DESIGN §9/§10, ROADMAP Phase 5). Ports are hand-rolled in-memory fakes, matching the
/// no-mocking-library idiom used elsewhere in this test project (see <c>ApplicationServiceTests</c>).
/// </summary>
public class ManageServiceTests
{
    private static readonly DateTimeOffset FixedNow = new(2026, 7, 4, 12, 0, 0, TimeSpan.Zero);

    // ----- Publish request / relist -----------------------------------------------------------

    [Fact]
    public async Task UpdateRoomAsync_NeverApprovedRoomRequestsPublished_SetsPublishRequestedNotPublished()
    {
        var (repo, managers, _, room, manager) = NewScenario(status: RoomStatus.Draft);
        AddPhoto(room);
        var service = CreateService(repo, managers, out var analytics);

        var result = await service.UpdateRoomAsync(manager.Id, room.Id, StatusOnlyRequest("published"));

        Assert.Null(result.Error);
        var stored = repo.Rooms.Single();
        Assert.Equal(RoomStatus.Draft, stored.Status); // not flipped yet — awaiting Admin moderation
        Assert.NotNull(stored.PublishRequestedAtUtc);
        Assert.Equal(FixedNow, stored.PublishRequestedAtUtc);
        Assert.Null(stored.FirstPublishedAtUtc);
        Assert.Contains(analytics.Events, e => e.EventType == "listing_publish_requested");
    }

    [Fact]
    public async Task UpdateRoomAsync_PreviouslyPublishedRoomRelists_SetsPublishedImmediately()
    {
        var (repo, managers, _, room, manager) = NewScenario(status: RoomStatus.Unlisted);
        room.FirstPublishedAtUtc = FixedNow.AddMonths(-2); // passed moderation once before
        AddPhoto(room);
        var service = CreateService(repo, managers, out var analytics);

        var result = await service.UpdateRoomAsync(manager.Id, room.Id, StatusOnlyRequest("published"));

        Assert.Null(result.Error);
        var stored = repo.Rooms.Single();
        Assert.Equal(RoomStatus.Published, stored.Status); // relisting is provider-controlled
        Assert.Null(stored.PublishRequestedAtUtc);
        Assert.DoesNotContain(analytics.Events, e => e.EventType == "listing_publish_requested");
    }

    // ----- Trusted-host single gate -------------------------------------------------------------

    [Fact]
    public async Task UpdateRoomAsync_TrustedHostPublishesNewRoom_PublishesImmediatelyWithoutQueueing()
    {
        var (repo, managers, _, room, manager) = NewScenario(status: RoomStatus.Draft);
        repo.TrustedHost = true;
        AddPhoto(room);
        var service = CreateService(repo, managers, out var analytics);

        var result = await service.UpdateRoomAsync(manager.Id, room.Id, StatusOnlyRequest("published"));

        Assert.Null(result.Error);
        var stored = repo.Rooms.Single();
        Assert.Equal(RoomStatus.Published, stored.Status);
        Assert.Equal(FixedNow, stored.FirstPublishedAtUtc);
        Assert.Null(stored.PublishRequestedAtUtc); // never joins the review queue
        Assert.DoesNotContain(analytics.Events, e => e.EventType == "listing_publish_requested");
        Assert.Contains(analytics.Events, e => e.EventType == "listing_moderated");
    }

    [Fact]
    public async Task UpdateRoomAsync_UntrustedHostPublishesNewRoom_StaysUnpublishedAndQueues()
    {
        var (repo, managers, _, room, manager) = NewScenario(status: RoomStatus.Draft);
        AddPhoto(room);
        var service = CreateService(repo, managers, out var analytics);

        var result = await service.UpdateRoomAsync(manager.Id, room.Id, StatusOnlyRequest("published"));

        Assert.Null(result.Error);
        var stored = repo.Rooms.Single();
        Assert.Equal(RoomStatus.Draft, stored.Status);
        Assert.Null(stored.FirstPublishedAtUtc);
        Assert.Equal(FixedNow, stored.PublishRequestedAtUtc);
        Assert.DoesNotContain(analytics.Events, e => e.EventType == "listing_moderated");
    }

    [Fact]
    public async Task UpdateRoomAsync_FirstListingReviewDisabled_AutoPublishesUntrustedHost()
    {
        var (repo, managers, venue, room, manager) = NewScenario(status: RoomStatus.Draft);
        AddPhoto(room);
        var service = CreateService(repo, managers, out var analytics, firstListingReviewRequired: false);

        var result = await service.UpdateRoomAsync(manager.Id, room.Id, StatusOnlyRequest("published"));

        Assert.Null(result.Error);
        Assert.Equal(RoomStatus.Published, room.Status);
        Assert.Equal(FixedNow, room.FirstPublishedAtUtc);
        Assert.Null(room.PublishRequestedAtUtc);
        Assert.True(venue.IsIdentityVerified);
        Assert.DoesNotContain(analytics.Events, e => e.EventType == "listing_publish_requested");
        Assert.Contains(analytics.Events, e => e.EventType == "listing_moderated");
    }

    [Fact]
    public async Task UpdateRoomAsync_TrustedHostAutoPublish_VerifiesTheVenue()
    {
        var (repo, managers, venue, room, manager) = NewScenario(status: RoomStatus.Draft);
        repo.TrustedHost = true;
        AddPhoto(room);
        var service = CreateService(repo, managers, out _);

        await service.UpdateRoomAsync(manager.Id, room.Id, StatusOnlyRequest("published"));

        Assert.Equal(RoomStatus.Published, repo.Rooms.Single().Status);
        Assert.True(venue.IsIdentityVerified); // invariant: published ⇒ venue verified
    }

    [Fact]
    public async Task UpdateRoomAsync_RelistOfAnUnverifiedVenuesRoom_RepairsTheVerifiedInvariant()
    {
        var (repo, managers, venue, room, manager) = NewScenario(status: RoomStatus.Unlisted);
        room.FirstPublishedAtUtc = FixedNow.AddMonths(-2);
        AddPhoto(room);
        var service = CreateService(repo, managers, out _);

        await service.UpdateRoomAsync(manager.Id, room.Id, StatusOnlyRequest("published"));

        Assert.Equal(RoomStatus.Published, repo.Rooms.Single().Status);
        Assert.True(venue.IsIdentityVerified);
    }

    [Fact]
    public async Task UpdateRoomAsync_UnverifiedVenuePublishRequest_LeavesTheVenueUnverified()
    {
        var (repo, managers, venue, room, manager) = NewScenario(status: RoomStatus.Draft);
        AddPhoto(room);
        var service = CreateService(repo, managers, out _);

        await service.UpdateRoomAsync(manager.Id, room.Id, StatusOnlyRequest("published"));

        Assert.False(venue.IsIdentityVerified); // verification comes with the operator's decision
    }

    [Fact]
    public async Task UpdateRoomAsync_TrustedHostWithNoPhotos_StillBlockedByTheAutomaticGate()
    {
        var (repo, managers, _, room, manager) = NewScenario(status: RoomStatus.Draft);
        repo.TrustedHost = true;
        var service = CreateService(repo, managers, out _);

        var result = await service.UpdateRoomAsync(manager.Id, room.Id, StatusOnlyRequest("published"));

        Assert.Equal(ManageErrorCodes.NoPhotos, result.Error!.Code);
        Assert.Equal(RoomStatus.Draft, repo.Rooms.Single().Status);
    }

    [Fact]
    public async Task UpdateRoomAsync_TrustedHostWithOpenHoursFlagOnAndNoOpenHours_StillBlocked()
    {
        var (repo, managers, _, room, manager) = NewScenario(status: RoomStatus.Draft);
        repo.TrustedHost = true;
        AddPhoto(room);
        var service = CreateService(repo, managers, out _, openHoursRequired: true, roomHasOpenHours: false);

        var result = await service.UpdateRoomAsync(manager.Id, room.Id, StatusOnlyRequest("published"));

        Assert.Equal(ManageErrorCodes.NoOpenHours, result.Error!.Code);
        Assert.Equal(RoomStatus.Draft, repo.Rooms.Single().Status);
    }

    [Fact]
    public async Task UpdateRoomAsync_HostBecomesTrustedBetweenRequests_PublishesTheQueuedRoom()
    {
        var (repo, managers, _, room, manager) = NewScenario(status: RoomStatus.Draft);
        AddPhoto(room);
        var service = CreateService(repo, managers, out _);
        await service.UpdateRoomAsync(manager.Id, room.Id, StatusOnlyRequest("published"));
        Assert.NotNull(repo.Rooms.Single().PublishRequestedAtUtc);

        repo.TrustedHost = true; // a different listing of theirs got approved meanwhile
        await service.UpdateRoomAsync(manager.Id, room.Id, StatusOnlyRequest("published"));

        var stored = repo.Rooms.Single();
        Assert.Equal(RoomStatus.Published, stored.Status);
        Assert.Null(stored.PublishRequestedAtUtc); // the pending request is consumed, not left behind
    }

    [Fact]
    public async Task UpdateRoomAsync_OperatorUnlistedRoom_CannotBeRepublishedByManager()
    {
        var (repo, managers, _, room, manager) = NewScenario(status: RoomStatus.Unlisted);
        room.FirstPublishedAtUtc = FixedNow.AddMonths(-2);
        room.OperatorUnlistedAtUtc = FixedNow.AddDays(-1);
        room.OperatorUnlistedBy = "operator@steeple";
        AddPhoto(room);
        var service = CreateService(repo, managers, out _);

        var result = await service.UpdateRoomAsync(manager.Id, room.Id, StatusOnlyRequest("published"));

        Assert.Equal(ManageErrorCodes.OperatorUnlisted, result.Error!.Code);
        Assert.Equal(RoomStatus.Unlisted, room.Status);
        Assert.Equal(FixedNow.AddDays(-1), room.OperatorUnlistedAtUtc);
    }

    [Fact]
    public async Task UpdateRoomAsync_WithdrawRequestByAskingForDraft_ClearsPublishRequestedAtUtc()
    {
        var (repo, managers, _, room, manager) = NewScenario(status: RoomStatus.Draft);
        room.PublishRequestedAtUtc = FixedNow.AddDays(-1); // already in the moderation queue
        var service = CreateService(repo, managers, out _);

        var result = await service.UpdateRoomAsync(manager.Id, room.Id, StatusOnlyRequest("draft"));

        Assert.Null(result.Error);
        Assert.Null(repo.Rooms.Single().PublishRequestedAtUtc);
    }

    [Fact]
    public async Task UpdateRoomAsync_WithdrawRequestByAskingForUnlisted_ClearsPublishRequestedAtUtc()
    {
        var (repo, managers, _, room, manager) = NewScenario(status: RoomStatus.Draft);
        room.PublishRequestedAtUtc = FixedNow.AddDays(-1);
        var service = CreateService(repo, managers, out _);

        var result = await service.UpdateRoomAsync(manager.Id, room.Id, StatusOnlyRequest("unlisted"));

        Assert.Null(result.Error);
        Assert.Null(repo.Rooms.Single().PublishRequestedAtUtc);
    }

    [Fact]
    public async Task UpdateRoomAsync_RequestingPublishTwice_DoesNotResetTheOriginalRequestTimestamp()
    {
        var (repo, managers, _, room, manager) = NewScenario(status: RoomStatus.Draft);
        AddPhoto(room);
        var service = CreateService(repo, managers, out var analytics);
        await service.UpdateRoomAsync(manager.Id, room.Id, StatusOnlyRequest("published"));
        var firstRequestedAt = repo.Rooms.Single().PublishRequestedAtUtc;
        analytics.Events.Clear();

        var result = await service.UpdateRoomAsync(manager.Id, room.Id, StatusOnlyRequest("published"));

        Assert.Null(result.Error);
        Assert.Equal(firstRequestedAt, repo.Rooms.Single().PublishRequestedAtUtc);
        Assert.DoesNotContain(analytics.Events, e => e.EventType == "listing_publish_requested");
    }

    // ----- No-photos publish gate ---------------------------------------------------------------

    [Fact]
    public async Task UpdateRoomAsync_PublishRequestWithNoPhotos_FailsAndLeavesPublishRequestedAtUtcNull()
    {
        var (repo, managers, _, room, manager) = NewScenario(status: RoomStatus.Draft);
        var service = CreateService(repo, managers, out var analytics);

        var result = await service.UpdateRoomAsync(manager.Id, room.Id, StatusOnlyRequest("published"));

        Assert.Null(result.Value);
        Assert.Equal(ManageErrorCodes.NoPhotos, result.Error!.Code);
        Assert.Null(repo.Rooms.Single().PublishRequestedAtUtc);
        Assert.Equal(RoomStatus.Draft, repo.Rooms.Single().Status);
        Assert.DoesNotContain(analytics.Events, e => e.EventType == "listing_publish_requested");
    }

    [Fact]
    public async Task UpdateRoomAsync_PublishRequestWithAtLeastOnePhoto_Succeeds()
    {
        var (repo, managers, _, room, manager) = NewScenario(status: RoomStatus.Draft);
        AddPhoto(room);
        var service = CreateService(repo, managers, out _);

        var result = await service.UpdateRoomAsync(manager.Id, room.Id, StatusOnlyRequest("published"));

        Assert.Null(result.Error);
        Assert.NotNull(repo.Rooms.Single().PublishRequestedAtUtc);
    }

    [Fact]
    public async Task UpdateRoomAsync_RelistWithNoPhotos_FailsWithNoPhotos()
    {
        var (repo, managers, _, room, manager) = NewScenario(status: RoomStatus.Unlisted);
        room.FirstPublishedAtUtc = FixedNow.AddMonths(-2); // passed moderation once before
        var service = CreateService(repo, managers, out _);

        var result = await service.UpdateRoomAsync(manager.Id, room.Id, StatusOnlyRequest("published"));

        Assert.Null(result.Value);
        Assert.Equal(ManageErrorCodes.NoPhotos, result.Error!.Code);
        Assert.Equal(RoomStatus.Unlisted, repo.Rooms.Single().Status);
    }

    [Fact]
    public async Task UpdateRoomAsync_WithdrawWithNoPhotos_StillSucceeds()
    {
        var (repo, managers, _, room, manager) = NewScenario(status: RoomStatus.Draft);
        room.PublishRequestedAtUtc = FixedNow.AddDays(-1);
        var service = CreateService(repo, managers, out _);

        var result = await service.UpdateRoomAsync(manager.Id, room.Id, StatusOnlyRequest("draft"));

        Assert.Null(result.Error);
        Assert.Null(repo.Rooms.Single().PublishRequestedAtUtc);
    }

    [Fact]
    public async Task UpdateRoomAsync_UnlistWithNoPhotos_StillSucceeds()
    {
        var (repo, managers, _, room, manager) = NewScenario(status: RoomStatus.Published);
        repo.HasFutureConfirmedOccurrences = false;
        var service = CreateService(repo, managers, out _);

        var result = await service.UpdateRoomAsync(manager.Id, room.Id, StatusOnlyRequest("unlisted"));

        Assert.Null(result.Error);
        Assert.Equal(RoomStatus.Unlisted, repo.Rooms.Single().Status);
    }

    // ----- Open-hours publish gate (flag-gated) -------------------------------------------------

    [Fact]
    public async Task UpdateRoomAsync_PublishWithFlagOnAndNoOpenHours_FailsWithNoOpenHours()
    {
        var (repo, managers, _, room, manager) = NewScenario(status: RoomStatus.Draft);
        AddPhoto(room); // photo gate satisfied — isolate the open-hours gate
        var service = CreateService(repo, managers, out _, openHoursRequired: true, roomHasOpenHours: false);

        var result = await service.UpdateRoomAsync(manager.Id, room.Id, StatusOnlyRequest("published"));

        Assert.Null(result.Value);
        Assert.Equal(ManageErrorCodes.NoOpenHours, result.Error!.Code);
        Assert.Null(repo.Rooms.Single().PublishRequestedAtUtc);
        Assert.Equal(RoomStatus.Draft, repo.Rooms.Single().Status);
    }

    [Fact]
    public async Task UpdateRoomAsync_PublishWithFlagOnAndOpenHoursPresent_Succeeds()
    {
        var (repo, managers, _, room, manager) = NewScenario(status: RoomStatus.Draft);
        AddPhoto(room);
        var service = CreateService(repo, managers, out _, openHoursRequired: true, roomHasOpenHours: true);

        var result = await service.UpdateRoomAsync(manager.Id, room.Id, StatusOnlyRequest("published"));

        Assert.Null(result.Error);
        Assert.NotNull(repo.Rooms.Single().PublishRequestedAtUtc);
    }

    [Fact]
    public async Task UpdateRoomAsync_PublishWithFlagOffAndNoOpenHours_Succeeds()
    {
        var (repo, managers, _, room, manager) = NewScenario(status: RoomStatus.Draft);
        AddPhoto(room);
        var service = CreateService(repo, managers, out _, openHoursRequired: false, roomHasOpenHours: false);

        var result = await service.UpdateRoomAsync(manager.Id, room.Id, StatusOnlyRequest("published"));

        Assert.Null(result.Error);
        Assert.NotNull(repo.Rooms.Single().PublishRequestedAtUtc);
    }

    [Fact]
    public async Task UpdateRoomAsync_UnlistWithFlagOnAndNoOpenHours_StillSucceeds()
    {
        // The gate fires only on publish, exactly like no_photos.
        var (repo, managers, _, room, manager) = NewScenario(status: RoomStatus.Published);
        repo.HasFutureConfirmedOccurrences = false;
        var service = CreateService(repo, managers, out _, openHoursRequired: true, roomHasOpenHours: false);

        var result = await service.UpdateRoomAsync(manager.Id, room.Id, StatusOnlyRequest("unlisted"));

        Assert.Null(result.Error);
        Assert.Equal(RoomStatus.Unlisted, repo.Rooms.Single().Status);
    }

    // ----- Unpublish guard ---------------------------------------------------------------------

    [Fact]
    public async Task UpdateRoomAsync_UnpublishWithActiveBookings_ReturnsHasActiveBookingsAndLeavesStatusUnchanged()
    {
        var (repo, managers, _, room, manager) = NewScenario(status: RoomStatus.Published);
        repo.HasFutureConfirmedOccurrences = true;
        var service = CreateService(repo, managers, out _);

        var result = await service.UpdateRoomAsync(manager.Id, room.Id, StatusOnlyRequest("unlisted"));

        Assert.Null(result.Value);
        Assert.Equal(ManageErrorCodes.HasActiveBookings, result.Error!.Code);
        Assert.Equal(RoomStatus.Published, repo.Rooms.Single().Status);
    }

    [Fact]
    public async Task UpdateRoomAsync_UnpublishWithoutActiveBookings_Succeeds()
    {
        var (repo, managers, _, room, manager) = NewScenario(status: RoomStatus.Published);
        repo.HasFutureConfirmedOccurrences = false;
        var service = CreateService(repo, managers, out _);

        var result = await service.UpdateRoomAsync(manager.Id, room.Id, StatusOnlyRequest("unlisted"));

        Assert.Null(result.Error);
        Assert.Equal(RoomStatus.Unlisted, repo.Rooms.Single().Status);
    }

    // ----- Venue geocoding ----------------------------------------------------------------------

    [Fact]
    public async Task CreateVenueAsync_AddressGeocodesOutsideBeachhead_SucceedsAndPersistsCoordinates()
    {
        var repo = new FakeManageRepository();
        var managers = new FakeVenueManagerRepository();
        var geocoding = new FakeGeocodingGateway { Point = new GeoPoint(-33.8688, 151.2093) }; // Sydney, outside beachhead
        var service = CreateService(repo, managers, out _, geocoding);

        var result = await service.CreateVenueAsync(Guid.NewGuid(), NewSaveVenueRequest(
            addressLine: "1 Martin Place", suburb: "Sydney", postcode: "2000"));

        Assert.Null(result.Error);
        var venue = Assert.Single(repo.Venues);
        Assert.Equal(-33.8688, venue.Latitude);
        Assert.Equal(151.2093, venue.Longitude);
        Assert.Equal("1 Martin Place, Sydney, 2000", geocoding.Address);
    }

    [Fact]
    public async Task CreateVenueAsync_AddressDoesNotGeocode_ReturnsInvalidVenue()
    {
        var repo = new FakeManageRepository();
        var managers = new FakeVenueManagerRepository();
        var geocoding = new FakeGeocodingGateway { Point = null };
        var service = CreateService(repo, managers, out _, geocoding);

        var result = await service.CreateVenueAsync(Guid.NewGuid(), NewSaveVenueRequest());

        Assert.Null(result.Value);
        Assert.Equal(ManageErrorCodes.InvalidVenue, result.Error!.Code);
        Assert.Empty(repo.Venues);
    }

    [Fact]
    public async Task CreateVenueAsync_AddressInsideBeachhead_Succeeds()
    {
        var repo = new FakeManageRepository();
        var managers = new FakeVenueManagerRepository();
        var geocoding = new FakeGeocodingGateway { Point = new GeoPoint(38.9012, -77.2653) }; // Vienna, VA
        var service = CreateService(repo, managers, out _, geocoding);

        var result = await service.CreateVenueAsync(Guid.NewGuid(), NewSaveVenueRequest());

        Assert.Null(result.Error);
        Assert.NotNull(result.Value);
        Assert.Single(repo.Venues);
    }

    [Fact]
    public async Task UpdateVenueAsync_AddressChangedToOutsideBeachhead_SucceedsAndUpdatesCoordinates()
    {
        var (repo, managers, venue, _, manager) = NewScenario();
        var geocoding = new FakeGeocodingGateway { Point = new GeoPoint(40.7128, -74.0060) };
        var service = CreateService(repo, managers, out _, geocoding);

        var result = await service.UpdateVenueAsync(
            manager.Id, venue.Id, NewSaveVenueRequest(addressLine: "123 New Street"));

        Assert.Null(result.Error);
        var updated = Assert.Single(repo.Venues);
        Assert.Equal(40.7128, updated.Latitude);
        Assert.Equal(-74.0060, updated.Longitude);
    }

    [Fact]
    public async Task UpdateVenueAsync_AddressUnchanged_DoesNotReGeocode()
    {
        var (repo, managers, venue, _, manager) = NewScenario();
        var geocoding = new FakeGeocodingGateway { Point = null }; // would fail validation if called
        var service = CreateService(repo, managers, out _, geocoding);

        // Same address/suburb/postcode as NewVenue() below — only the name changes.
        var request = NewSaveVenueRequest(
            name: "Renamed Venue", addressLine: venue.AddressLine, suburb: venue.Suburb, postcode: venue.Postcode);
        var result = await service.UpdateVenueAsync(manager.Id, venue.Id, request);

        Assert.Null(result.Error);
        Assert.False(geocoding.WasCalled);
        Assert.Equal("Renamed Venue", repo.Venues.Single().Name);
    }

    // ----- Timezone self-service ---------------------------------------------------------------

    [Fact]
    public async Task CreateVenueAsync_WithValidTimezone_HonorsIt()
    {
        var repo = new FakeManageRepository();
        var managers = new FakeVenueManagerRepository();
        var service = CreateService(repo, managers, out _);

        var result = await service.CreateVenueAsync(Guid.NewGuid(), NewSaveVenueRequest(timezone: "America/Chicago"));

        Assert.Null(result.Error);
        Assert.Equal("America/Chicago", repo.Venues.Single().Timezone);
    }

    [Fact]
    public async Task CreateVenueAsync_WithoutTimezone_DefaultsToBeachhead()
    {
        var repo = new FakeManageRepository();
        var managers = new FakeVenueManagerRepository();
        var service = CreateService(repo, managers, out _);

        var result = await service.CreateVenueAsync(Guid.NewGuid(), NewSaveVenueRequest());

        Assert.Null(result.Error);
        Assert.Equal("America/New_York", repo.Venues.Single().Timezone);
    }

    [Theory]
    [InlineData("EST")]
    [InlineData("Mars/Olympus")]
    [InlineData("notimezone")]
    public async Task CreateVenueAsync_WithBadTimezone_ReturnsInvalidVenue(string timezone)
    {
        var repo = new FakeManageRepository();
        var managers = new FakeVenueManagerRepository();
        var service = CreateService(repo, managers, out _);

        var result = await service.CreateVenueAsync(Guid.NewGuid(), NewSaveVenueRequest(timezone: timezone));

        Assert.Null(result.Value);
        Assert.Equal(ManageErrorCodes.InvalidVenue, result.Error!.Code);
        Assert.Empty(repo.Venues);
    }

    [Fact]
    public async Task UpdateVenueAsync_SameTimezone_IsNoOpEvenWithFutureOccurrences()
    {
        var (repo, managers, venue, _, manager) = NewScenario();
        venue.Timezone = "America/New_York";
        repo.HasFutureConfirmedVenueOccurrences = true;
        var service = CreateService(repo, managers, out _);

        var request = NewSaveVenueRequest(
            addressLine: venue.AddressLine, suburb: venue.Suburb, postcode: venue.Postcode,
            timezone: "America/New_York");
        var result = await service.UpdateVenueAsync(manager.Id, venue.Id, request);

        Assert.Null(result.Error);
        Assert.Equal("America/New_York", repo.Venues.Single().Timezone);
    }

    [Fact]
    public async Task UpdateVenueAsync_ChangeTimezoneWithFutureConfirmedOccurrences_ReturnsHasActiveBookings()
    {
        var (repo, managers, venue, _, manager) = NewScenario();
        venue.Timezone = "America/New_York";
        repo.HasFutureConfirmedVenueOccurrences = true;
        var service = CreateService(repo, managers, out _);

        var request = NewSaveVenueRequest(
            addressLine: venue.AddressLine, suburb: venue.Suburb, postcode: venue.Postcode,
            timezone: "America/Chicago");
        var result = await service.UpdateVenueAsync(manager.Id, venue.Id, request);

        Assert.Null(result.Value);
        Assert.Equal(ManageErrorCodes.HasActiveBookings, result.Error!.Code);
        Assert.Equal("America/New_York", repo.Venues.Single().Timezone); // unchanged
    }

    [Fact]
    public async Task UpdateVenueAsync_ChangeTimezoneWithoutFutureOccurrences_Succeeds()
    {
        var (repo, managers, venue, _, manager) = NewScenario();
        venue.Timezone = "America/New_York";
        repo.HasFutureConfirmedVenueOccurrences = false;
        var service = CreateService(repo, managers, out _);

        var request = NewSaveVenueRequest(
            addressLine: venue.AddressLine, suburb: venue.Suburb, postcode: venue.Postcode,
            timezone: "America/Chicago");
        var result = await service.UpdateVenueAsync(manager.Id, venue.Id, request);

        Assert.Null(result.Error);
        Assert.Equal("America/Chicago", repo.Venues.Single().Timezone);
    }

    [Fact]
    public async Task UpdateVenueAsync_WhitespaceTimezone_KeepsCurrent()
    {
        var (repo, managers, venue, _, manager) = NewScenario();
        venue.Timezone = "America/New_York";
        repo.HasFutureConfirmedVenueOccurrences = true; // would block a real change
        var service = CreateService(repo, managers, out _);

        var request = NewSaveVenueRequest(
            addressLine: venue.AddressLine, suburb: venue.Suburb, postcode: venue.Postcode,
            timezone: "   ");
        var result = await service.UpdateVenueAsync(manager.Id, venue.Id, request);

        Assert.Null(result.Error);
        Assert.Equal("America/New_York", repo.Venues.Single().Timezone);
    }

    // ----- Venue verification ------------------------------------------------------------------

    [Fact]
    public async Task SubmitVenueVerificationAsync_ValidRequest_CreatesPendingRequest()
    {
        var (repo, managers, venue, _, manager) = NewScenario();
        var service = CreateService(repo, managers, out var analytics);

        var result = await service.SubmitVenueVerificationAsync(manager.Id, venue.Id, NewVerificationRequest());

        Assert.Null(result.Error);
        Assert.Equal("pending", result.Value!.VerificationStatus);
        var stored = Assert.Single(repo.VerificationRequests);
        Assert.Equal(VenueVerificationStatus.Pending, stored.Status);
        Assert.Equal(manager.Id, stored.RequestedByUserId);
        Assert.Equal(FixedNow, stored.RequestedAtUtc);
        Assert.Single(stored.Documents);
        Assert.Contains(analytics.Events, e => e.EventType == "venue_verification_requested");
    }

    [Fact]
    public async Task SubmitVenueVerificationAsync_AlreadyVerified_ReturnsAlreadyVerified()
    {
        var (repo, managers, venue, _, manager) = NewScenario();
        venue.IsIdentityVerified = true;
        var service = CreateService(repo, managers, out _);

        var result = await service.SubmitVenueVerificationAsync(manager.Id, venue.Id, NewVerificationRequest());

        Assert.Null(result.Value);
        Assert.Equal(ManageErrorCodes.AlreadyVerified, result.Error!.Code);
        Assert.Empty(repo.VerificationRequests);
    }

    [Fact]
    public async Task SubmitVenueVerificationAsync_PendingRequestExists_ReturnsVerificationPending()
    {
        var (repo, managers, venue, _, manager) = NewScenario();
        repo.VerificationRequests.Add(NewPendingVerification(venue.Id, manager.Id));
        var service = CreateService(repo, managers, out _);

        var result = await service.SubmitVenueVerificationAsync(manager.Id, venue.Id, NewVerificationRequest());

        Assert.Null(result.Value);
        Assert.Equal(ManageErrorCodes.VerificationPending, result.Error!.Code);
        Assert.Single(repo.VerificationRequests);
    }

    [Fact]
    public async Task SubmitVenueVerificationAsync_InvalidDocumentUrl_ReturnsInvalidVerification()
    {
        var (repo, managers, venue, _, manager) = NewScenario();
        var service = CreateService(repo, managers, out _);
        var request = NewVerificationRequest(url: "not-a-url");

        var result = await service.SubmitVenueVerificationAsync(manager.Id, venue.Id, request);

        Assert.Null(result.Value);
        Assert.Equal(ManageErrorCodes.InvalidVerification, result.Error!.Code);
        Assert.Empty(repo.VerificationRequests);
    }

    // ----- Party scoping ------------------------------------------------------------------------

    [Fact]
    public async Task UpdateRoomAsync_CallerIsNotVenueManager_ReturnsNotFound()
    {
        var (repo, managers, _, room, _) = NewScenario();
        var service = CreateService(repo, managers, out _);
        var stranger = Guid.NewGuid();

        var result = await service.UpdateRoomAsync(stranger, room.Id, StatusOnlyRequest("unlisted"));

        Assert.Null(result.Value);
        Assert.Equal(ManageErrorCodes.NotFound, result.Error!.Code);
    }

    // ----- Scenario / request builders ----------------------------------------------------------

    private static (FakeManageRepository Repo, FakeVenueManagerRepository Managers, Venue Venue, Room Room, User Manager) NewScenario(
        RoomStatus status = RoomStatus.Published)
    {
        var venue = NewVenue();
        var room = NewRoom(venue, status);
        var manager = new User
        {
            Id = Guid.NewGuid(),
            DisplayName = "Casey Manager",
            Email = "casey@example.com",
            CreatedAtUtc = FixedNow,
        };

        var repo = new FakeManageRepository();
        repo.Venues.Add(venue);
        repo.Rooms.Add(room);

        var managers = new FakeVenueManagerRepository();
        managers.AddManager(venue.Id, manager.Id);

        return (repo, managers, venue, room, manager);
    }

    private static Venue NewVenue() => new()
    {
        Id = Guid.NewGuid(),
        Name = "Grace Test Venue",
        Slug = $"grace-{Guid.NewGuid():N}",
        Description = "A welcoming space.",
        AddressLine = "123 Church St",
        Suburb = "Vienna",
        Postcode = "22180",
        Latitude = 38.9012,
        Longitude = -77.2653,
        CreatedAtUtc = FixedNow,
        UpdatedAtUtc = FixedNow,
    };

    private static Room NewRoom(Venue venue, RoomStatus status) => new()
    {
        Id = Guid.NewGuid(),
        VenueId = venue.Id,
        Venue = venue,
        Name = "Fellowship Hall",
        Slug = $"fellowship-hall-{Guid.NewGuid():N}",
        Description = "A large hall.",
        Capacity = 50,
        PricePerHour = 45m,
        Status = status,
        CreatedAtUtc = FixedNow,
        UpdatedAtUtc = FixedNow,
    };

    private static void AddPhoto(Room room) => room.Photos.Add(new RoomPhoto
    {
        Id = Guid.NewGuid(),
        RoomId = room.Id,
        Room = room,
        Url = "https://example.com/photo.jpg",
        CreatedAtUtc = FixedNow,
        IsPrimary = true,
    });

    private static SaveRoomRequest StatusOnlyRequest(string status) =>
        new(Name: null, Description: null, Capacity: null, PricePerHour: null, HouseRules: null,
            Status: status, Activities: null, Amenities: null, Accessibility: null);

    private static SaveVenueRequest NewSaveVenueRequest(
        string name = "New Grace Venue",
        string addressLine = "456 Chapel Rd",
        string suburb = "Vienna",
        string postcode = "22180",
        string? timezone = null) =>
        new(
            Name: name,
            Description: "A welcoming space for the community.",
            VenueType: null,
            AddressLine: addressLine,
            Suburb: suburb,
            Postcode: postcode,
            ContactEmail: null,
            ParkingInfo: null,
            TransitInfo: null,
            Timezone: timezone);

    private static SubmitVenueVerificationRequest NewVerificationRequest(string url = "https://docs.example.org/lease.pdf") =>
        new(
            ContactName: "Casey Manager",
            ContactEmail: "casey@example.com",
            EvidenceSummary: "Signed lease agreement authorizing us to list the fellowship hall for community use.",
            AttestedAuthority: true,
            Documents: [new VenueVerificationDocumentRequest("Lease agreement", url)]);

    private static VenueVerificationRequest NewPendingVerification(Guid venueId, Guid userId) => new()
    {
        Id = Guid.NewGuid(),
        VenueId = venueId,
        RequestedByUserId = userId,
        Status = VenueVerificationStatus.Pending,
        ContactName = "Casey Manager",
        EvidenceSummary = "Lease agreement is attached for review.",
        AttestedAuthority = true,
        RequestedAtUtc = FixedNow.AddHours(-1),
    };

    private static ManageService CreateService(
        FakeManageRepository repo,
        FakeVenueManagerRepository managers,
        out FakeAnalyticsSink analytics,
        IGeocodingGateway? geocoding = null,
        bool openHoursRequired = false,
        bool roomHasOpenHours = false,
        bool firstListingReviewRequired = true)
    {
        analytics = new FakeAnalyticsSink();
        var enabledFlags = new List<string>();
        if (openHoursRequired) enabledFlags.Add(FeatureFlagKeys.ManageOpenHoursRequired);
        if (firstListingReviewRequired) enabledFlags.Add(FeatureFlagKeys.ManageFirstListingReviewRequired);
        return new ManageService(
            repo,
            managers,
            geocoding ?? new FakeGeocodingGateway { Point = new GeoPoint(38.9012, -77.2653) },
            analytics,
            new FakeFeatureFlags(enabledFlags),
            new FakeAvailabilityService { RoomHasOpenHours = roomHasOpenHours },
            new FixedTimeProvider(FixedNow),
            Options.Create(new GeocodingOptions()));
    }

    // ----- Fakes ---------------------------------------------------------------------------------

    private sealed class FixedTimeProvider(DateTimeOffset now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => now;
    }

    private sealed class FakeAnalyticsSink : IAnalyticsSink
    {
        public List<(string EventType, object? Payload)> Events { get; } = [];

        public Task TrackAsync(string eventType, object? payload = null, string? sessionId = null, CancellationToken ct = default)
        {
            Events.Add((eventType, payload));
            return Task.CompletedTask;
        }
    }

    private sealed class FakeFeatureFlags(IReadOnlyCollection<string> enabled) : IFeatureFlags
    {
        public bool IsEnabled(string key) => enabled.Contains(key);
    }

    private sealed class FakeAvailabilityService : IAvailabilityService
    {
        public bool RoomHasOpenHours { get; set; }

        public Task<bool> HasOpenHoursAsync(Guid roomId, CancellationToken ct = default) =>
            Task.FromResult(RoomHasOpenHours);

        public Task<ManageResult<RoomAvailabilityRulesDto>> GetRulesAsync(Guid callerId, Guid roomId, CancellationToken ct = default) =>
            throw new NotSupportedException();

        public Task<ManageResult<RoomAvailabilityRulesDto>> SaveRulesAsync(
            Guid callerId, Guid roomId, SaveAvailabilityRulesRequest request, CancellationToken ct = default) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<DayOpenHoursDto>?> GetPublicOpenHoursAsync(Guid roomId, CancellationToken ct = default) =>
            throw new NotSupportedException();

        public Task<AvailabilityReadResult<RoomAvailabilityDto>> GetPublicAvailabilityAsync(
            Guid roomId, DateOnly from, DateOnly to, CancellationToken ct = default) =>
            throw new NotSupportedException();

        public Task<AvailabilityReadResult<ScheduleCheckResultDto>> CheckScheduleAsync(
            Guid roomId, ScheduleDto? schedule, CancellationToken ct = default) =>
            throw new NotSupportedException();

        public Task<IReadOnlyDictionary<Guid, MatchedWindowDto>> FilterByWhenAsync(
            IReadOnlyList<(Guid RoomId, string Timezone)> candidates, AvailabilityFilter filter, CancellationToken ct = default) =>
            throw new NotSupportedException();

        public Task<StoredScheduleConflicts?> GetStoredScheduleConflictsAsync(
            Guid roomId, ScheduleDto schedule, CancellationToken ct = default) =>
            throw new NotSupportedException();

        public Task<AvailabilityReadResult<VenueCalendarDto>> GetVenueCalendarAsync(
            Guid callerId, Guid venueId, DateOnly? from, DateOnly? to, CancellationToken ct = default) =>
            throw new NotSupportedException();
    }

    private sealed class FakeGeocodingGateway : IGeocodingGateway
    {
        public GeoPoint? Point { get; set; }

        public bool WasCalled { get; private set; }
        public string? Address { get; private set; }

        public Task<GeoPoint?> GeocodeAsync(string address, CancellationToken ct = default)
        {
            WasCalled = true;
            Address = address;
            return Task.FromResult(Point);
        }

        public Task<IReadOnlyList<AddressSuggestion>> AutocompleteAsync(
            string text, bool unitedStatesOnly = false, CancellationToken ct = default) =>
            Task.FromResult<IReadOnlyList<AddressSuggestion>>([]);
    }

    private sealed class FakeVenueManagerRepository : IVenueManagerRepository
    {
        private readonly List<(Guid VenueId, Guid UserId)> _managers = [];

        public void AddManager(Guid venueId, Guid userId) => _managers.Add((venueId, userId));

        public Task<bool> IsManagerAsync(Guid userId, Guid venueId, CancellationToken ct = default) =>
            Task.FromResult(_managers.Any(m => m.VenueId == venueId && m.UserId == userId));

        public Task<IReadOnlyList<Guid>> GetManagedVenueIdsAsync(Guid userId, CancellationToken ct = default) =>
            Task.FromResult<IReadOnlyList<Guid>>(
                _managers.Where(m => m.UserId == userId).Select(m => m.VenueId).Distinct().ToList());

        public Task<IReadOnlyList<Venue>> GetManagedVenuesAsync(Guid userId, CancellationToken ct = default) =>
            Task.FromResult<IReadOnlyList<Venue>>([]);

        public Task<IReadOnlyList<User>> GetManagersAsync(Guid venueId, CancellationToken ct = default) =>
            Task.FromResult<IReadOnlyList<User>>([]);
    }

    /// <summary>
    /// In-memory stand-in for <see cref="IManageRepository"/>. Mutates the same object references
    /// the service holds (mirroring EF Core's change tracker), matching <c>FakeApplicationRepository</c>'s
    /// idiom in <c>ApplicationServiceTests</c>.
    /// </summary>
    private sealed class FakeManageRepository : IManageRepository
    {
        public List<Venue> Venues { get; } = [];

        public List<Room> Rooms { get; } = [];

        public List<VenueVerificationRequest> VerificationRequests { get; } = [];

        public List<IdempotencyRecord> IdempotencyRecords { get; } = [];

        public bool HasFutureConfirmedOccurrences { get; set; }

        public bool HasFutureConfirmedVenueOccurrences { get; set; }

        public Task<Venue?> GetVenueWithRoomsAsync(Guid venueId, CancellationToken ct = default)
        {
            var venue = Venues.FirstOrDefault(v => v.Id == venueId);
            if (venue is not null)
            {
                venue.Rooms = Rooms.Where(r => r.VenueId == venueId).ToList();
                venue.VerificationRequests = VerificationRequests.Where(r => r.VenueId == venueId).ToList();
            }

            return Task.FromResult(venue);
        }

        public Task<Room?> GetRoomWithVenueAsync(Guid roomId, CancellationToken ct = default)
        {
            var room = Rooms.FirstOrDefault(r => r.Id == roomId);
            if (room is not null)
            {
                room.Venue ??= Venues.FirstOrDefault(v => v.Id == room.VenueId);
            }

            return Task.FromResult(room);
        }

        public Task<bool> AddVenueWithManagerAsync(
            Venue venue, Guid managerUserId, IdempotencyRecord? idempotency = null, CancellationToken ct = default)
        {
            if (!TrySpendKey(idempotency))
            {
                return Task.FromResult(false);
            }

            Venues.Add(venue);
            return Task.FromResult(true);
        }

        public Task AddVenueVerificationRequestAsync(VenueVerificationRequest request, CancellationToken ct = default)
        {
            VerificationRequests.Add(request);
            return Task.CompletedTask;
        }

        public Task<bool> AddRoomAsync(Room room, IdempotencyRecord? idempotency = null, CancellationToken ct = default)
        {
            if (!TrySpendKey(idempotency))
            {
                return Task.FromResult(false);
            }

            Rooms.Add(room);
            return Task.FromResult(true);
        }

        public Task<Guid?> FindIdempotentResourceIdAsync(Guid userId, string scope, Guid key, CancellationToken ct = default) =>
            Task.FromResult(IdempotencyRecords
                .FirstOrDefault(r => r.UserId == userId && r.Scope == scope && r.Key == key)?.ResourceId);

        /// <summary>Stands in for the ledger's primary key: a key can only be spent once.</summary>
        private bool TrySpendKey(IdempotencyRecord? idempotency)
        {
            if (idempotency is null)
            {
                return true;
            }

            if (IdempotencyRecords.Any(r =>
                    r.UserId == idempotency.UserId && r.Scope == idempotency.Scope && r.Key == idempotency.Key))
            {
                return false;
            }

            IdempotencyRecords.Add(idempotency);
            return true;
        }

        public Task SaveChangesAsync(CancellationToken ct = default) => Task.CompletedTask;

        public Task<bool> VenueSlugExistsAsync(string slug, CancellationToken ct = default) =>
            Task.FromResult(Venues.Any(v => v.Slug == slug));

        public Task<bool> RoomSlugExistsAsync(Guid venueId, string slug, CancellationToken ct = default) =>
            Task.FromResult(Rooms.Any(r => r.VenueId == venueId && r.Slug == slug));

        public Task<bool> HasFutureConfirmedOccurrencesAsync(Guid roomId, DateTimeOffset nowUtc, CancellationToken ct = default) =>
            Task.FromResult(HasFutureConfirmedOccurrences);

        public Task<bool> HasFutureConfirmedVenueOccurrencesAsync(Guid venueId, DateTimeOffset nowUtc, CancellationToken ct = default) =>
            Task.FromResult(HasFutureConfirmedVenueOccurrences);

        public Task<bool> HasPublishedRoomsAsync(Guid venueId, CancellationToken ct = default) =>
            Task.FromResult(Rooms.Any(r => r.VenueId == venueId && r.Status == RoomStatus.Published));

        public Task<bool> HasPendingVenueVerificationRequestAsync(Guid venueId, CancellationToken ct = default) =>
            Task.FromResult(VerificationRequests.Any(
                r => r.VenueId == venueId && r.Status == VenueVerificationStatus.Pending));

        public bool TrustedHost { get; set; }

        public Task<bool> IsTrustedHostAsync(Guid userId, CancellationToken ct = default) =>
            Task.FromResult(TrustedHost);

    }
}
