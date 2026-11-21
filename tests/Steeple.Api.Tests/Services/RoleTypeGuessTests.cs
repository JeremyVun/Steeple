namespace Steeple.Api.Tests.Services;

public class RoleTypeGuessTests
{
    [Theory]
    [InlineData("Senior Pastor", JobRoleType.SeniorPastor)]
    [InlineData("Lead Pastor - Grace Chapel", JobRoleType.SeniorPastor)]
    [InlineData("Pastor", JobRoleType.SeniorPastor)]
    [InlineData("Bivocational Preacher", JobRoleType.SeniorPastor)]
    [InlineData("Rector", JobRoleType.SeniorPastor)]
    [InlineData("Interim Pastor", JobRoleType.InterimPastor)]
    [InlineData("Part-Time Interim Pastor at Silver Spring CRC (Silver Spring, MD)", JobRoleType.InterimPastor)]
    [InlineData("Intentional Interim Minister", JobRoleType.InterimPastor)]
    [InlineData("Transitional Pastor", JobRoleType.InterimPastor)]
    [InlineData("Executive Pastor", JobRoleType.AssociatePastor)]
    [InlineData("Associate Pastor", JobRoleType.AssociatePastor)]
    [InlineData("Pastor of Discipleship", JobRoleType.AssociatePastor)]
    [InlineData("Worship Pastor", JobRoleType.Worship)]
    [InlineData("Part-Time Choir Director", JobRoleType.Worship)]
    [InlineData("Organist", JobRoleType.Worship)]
    [InlineData("Minister of Music", JobRoleType.Worship)]
    [InlineData("Youth Pastor", JobRoleType.Youth)]
    [InlineData("Director of Student Ministry (Full-Time)", JobRoleType.Youth)]
    [InlineData("Director of Children’s Ministry", JobRoleType.Children)]
    [InlineData("Kids Ministry Intern", JobRoleType.Children)]
    [InlineData("Nursery Coordinator", JobRoleType.Children)]
    [InlineData("Hospital Chaplain", JobRoleType.Chaplain)]
    [InlineData("Missions Pastor", JobRoleType.Missions)]
    [InlineData("Church Planter", JobRoleType.Missions)]
    [InlineData("Middle School Mathematics Teacher", JobRoleType.Teacher)]
    [InlineData("Music Teacher", JobRoleType.Teacher)]
    [InlineData("K-5th Grade Teacher Assistant", JobRoleType.Teacher)]
    [InlineData("School of Divinity - Adjunct Faculty (General)", JobRoleType.Faculty)]
    [InlineData("Assistant Professor of Theology", JobRoleType.Faculty)]
    [InlineData("Head of School", JobRoleType.SchoolLeader)]
    [InlineData("Principal", JobRoleType.SchoolLeader)]
    [InlineData("Dean of Students", JobRoleType.SchoolLeader)]
    [InlineData("Administrative Assistant", JobRoleType.Administration)]
    [InlineData("Diocesan Administrator", JobRoleType.Administration)]
    [InlineData("Office Manager", JobRoleType.Administration)]
    [InlineData("Director of Operations", JobRoleType.Operations)]
    [InlineData("Facilities Manager", JobRoleType.Operations)]
    [InlineData("Media & Technology Director", JobRoleType.Communications)]
    [InlineData("Communications Coordinator", JobRoleType.Communications)]
    public void ATitle_ThatNamesItsWork_IsGuessed(string title, JobRoleType expected)
    {
        Assert.Equal(expected, RoleTypeGuess.For(title));
    }

    [Theory]
    [InlineData("Director of Engagement")]
    [InlineData("Director of Development")]
    [InlineData("Pastoral Care Volunteer")]
    [InlineData("Someone to administer the sacraments")]
    [InlineData("Director")]
    [InlineData("Deanery Clerk")]
    [InlineData("")]
    [InlineData(null)]
    public void ATitle_ThatDoesNot_IsLeftUnset(string? title)
    {
        Assert.Null(RoleTypeGuess.For(title));
    }
}
