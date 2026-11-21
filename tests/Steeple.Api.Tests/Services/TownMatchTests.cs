namespace Steeple.Api.Tests.Services;

public class TownMatchTests
{
    [Theory]
    [InlineData("Arlington", "Arlington")]
    [InlineData("arlington, va", "Arlington")]
    [InlineData("Front Royal Virginia", "Front Royal")]
    [InlineData("Leesburgh", "Leesburg")]
    [InlineData("Charlottesvile VA", "Charlottesville")]
    [InlineData("Saint Michaels", "St. Michaels")]
    [InlineData("Fort Washington", "Ft Washington")]
    [InlineData("Clarendon, Arlington", "Arlington")]
    [InlineData("22201", "Arlington")]
    [InlineData("Montréal", "Montreal")]
    public void Names_TheTownTyped_IsTrue(string typed, string town) => Assert.True(TownMatch.Names(typed, town));

    [Theory]
    [InlineData("zzqx nowhere", "Fort Cobb")]
    [InlineData("Qwxyzton", "Richmond")]
    [InlineData("Atlantis", "Atlanta")]
    [InlineData("Ashburn", "Sterling")]
    [InlineData("Front", "Front Royal")]
    [InlineData("Fairfax", "")]
    public void Names_AnotherTown_IsFalse(string typed, string town) => Assert.False(TownMatch.Names(typed, town));
}
