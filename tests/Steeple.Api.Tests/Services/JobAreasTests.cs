namespace Steeple.Api.Tests.Services;

public class JobAreasTests
{
    /// <summary>
    /// Every Virginia, DC and Maryland town of the design prototype
    /// (docs/backlog/job-board/comps/data.js), at the prototype's coordinates, with the area the
    /// prototype drew it in. The radii in <see cref="JobAreas.All"/> were chosen to make this pass.
    /// </summary>
    [Theory]
    [InlineData("Washington", "DC", 38.907, -77.037, "dc-metro")]
    [InlineData("Alexandria", "VA", 38.805, -77.047, "dc-metro")]
    [InlineData("Arlington", "VA", 38.88, -77.106, "dc-metro")]
    [InlineData("Woodbridge", "VA", 38.658, -77.25, "dc-metro")]
    [InlineData("Sterling", "VA", 39.006, -77.429, "dc-metro")]
    [InlineData("Herndon", "VA", 38.97, -77.386, "dc-metro")]
    [InlineData("Ashburn", "VA", 39.044, -77.487, "dc-metro")]
    [InlineData("Leesburg", "VA", 39.116, -77.564, "dc-metro")]
    [InlineData("Bowie", "MD", 38.943, -76.73, "dc-metro")]
    [InlineData("Bethesda", "MD", 38.985, -77.095, "dc-metro")]
    [InlineData("Germantown", "MD", 39.173, -77.272, "dc-metro")]
    [InlineData("Silver Spring", "MD", 38.991, -77.026, "dc-metro")]
    [InlineData("Lutherville", "MD", 39.421, -76.626, "baltimore")]
    [InlineData("Sykesville", "MD", 39.374, -76.968, "baltimore")]
    [InlineData("Fredericksburg", "VA", 38.303, -77.461, "fredericksburg")]
    [InlineData("King George", "VA", 38.268, -77.184, "fredericksburg")]
    [InlineData("Rhoadesville", "VA", 38.283, -77.912, "fredericksburg")]
    [InlineData("Chesapeake", "VA", 36.768, -76.287, "hampton-roads")]
    [InlineData("Virginia Beach", "VA", 36.853, -75.978, "hampton-roads")]
    [InlineData("Williamsburg", "VA", 37.271, -76.707, "hampton-roads")]
    [InlineData("Lynchburg", "VA", 37.414, -79.142, "lynchburg")]
    [InlineData("Forest", "VA", 37.364, -79.29, "lynchburg")]
    [InlineData("Richmond", "VA", 37.541, -77.436, "richmond")]
    [InlineData("Tuckahoe", "VA", 37.59, -77.556, "richmond")]
    [InlineData("Midlothian", "VA", 37.506, -77.649, "richmond")]
    [InlineData("Ashland", "VA", 37.759, -77.48, "richmond")]
    [InlineData("Front Royal", "VA", 38.918, -78.195, "shenandoah-charlottesville")]
    [InlineData("Staunton", "VA", 38.15, -79.072, "shenandoah-charlottesville")]
    [InlineData("Charlottesville", "VA", 38.029, -78.477, "shenandoah-charlottesville")]
    [InlineData("Gretna", "VA", 36.954, -79.359, "va-dc-md")]
    [InlineData("Stevensville", "MD", 38.981, -76.314, "va-dc-md")]
    public void KeyFor_PrototypeTown_FallsInThePrototypesArea(
        string town, string state, double latitude, double longitude, string expected)
    {
        Assert.True(JobAreas.KeyFor(state, latitude, longitude) == expected, $"{town}, {state}");
    }

    [Fact]
    public void KeyFor_TownInsideOneRadius_GetsThatArea() =>
        Assert.Equal("lynchburg", JobAreas.KeyFor("VA", 37.334, -79.523));

    [Theory]
    [InlineData("Woodbridge between Washington and Fredericksburg", "VA", 38.658, -77.25, "dc-metro", "fredericksburg")]
    [InlineData("Rhoadesville between Fredericksburg and the Valley", "VA", 38.283, -77.912, "fredericksburg", "shenandoah-charlottesville")]
    [InlineData("Sykesville between Baltimore and Washington", "MD", 39.374, -76.968, "baltimore", "dc-metro")]
    public void KeyFor_TownInsideTwoRadii_GetsTheNearerArea(
        string town, string state, double latitude, double longitude, string nearer, string farther)
    {
        Assert.True(DistanceKm(farther, latitude, longitude) <= Area(farther).RadiusKm, $"{town} is inside {farther}");
        Assert.True(DistanceKm(nearer, latitude, longitude) < DistanceKm(farther, latitude, longitude));

        Assert.Equal(nearer, JobAreas.KeyFor(state, latitude, longitude));
    }

    [Fact]
    public void KeyFor_TownInTheRegionOutsideEveryRadius_GetsTheRegionKey()
    {
        Assert.Equal(JobAreas.RegionKey, JobAreas.KeyFor("VA", 37.271, -79.941));
        Assert.Equal("va-dc-md", JobAreas.RegionKey);
    }

    [Theory]
    [InlineData("NC", 35.78, -78.639)]
    [InlineData("PA", 38.907, -77.037)]
    public void KeyFor_TownOutsideTheRegion_HasNoArea(string state, double latitude, double longitude) =>
        Assert.Null(JobAreas.KeyFor(state, latitude, longitude));

    [Fact]
    public void KeyFor_AreaThatDoesNotListTheTownsState_DoesNotClaimIt()
    {
        var fredericksburg = Area("fredericksburg");

        Assert.Equal("fredericksburg", JobAreas.KeyFor("VA", fredericksburg.Latitude, fredericksburg.Longitude));
        Assert.Equal(JobAreas.RegionKey, JobAreas.KeyFor("MD", fredericksburg.Latitude, fredericksburg.Longitude));
    }

    [Fact]
    public void All_IsTheSevenNamedAreas_EachInsideTheRegionAndItsOwnRadius()
    {
        Assert.Equal(
            ["dc-metro", "richmond", "hampton-roads", "lynchburg", "shenandoah-charlottesville", "fredericksburg", "baltimore"],
            JobAreas.All.Select(area => area.Key));
        Assert.All(JobAreas.All, area =>
        {
            Assert.NotEmpty(area.States);
            Assert.All(area.States, state => Assert.Contains(state, JobAreas.RegionStates));
            Assert.Equal(area.Key, JobAreas.KeyFor(area.States[^1], area.Latitude, area.Longitude));
        });
    }

    private static JobArea Area(string key) => JobAreas.All.Single(area => area.Key == key);

    private static double DistanceKm(string key, double latitude, double longitude) =>
        GeoMath.DistanceMeters(Area(key).Latitude, Area(key).Longitude, latitude, longitude) / 1000d;
}
