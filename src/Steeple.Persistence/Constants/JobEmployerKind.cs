namespace Steeple.Persistence.Constants;
/// <summary>The kind of organization hiring on the job board; stored as int, sent as a camelCase token.</summary>
public enum JobEmployerKind
{
    Church = 1,
    Denomination = 2,
    SeminaryCollege = 3,

    /// <summary>A school teaching kindergarten to grade 6.</summary>
    SchoolK6 = 4,

    /// <summary>A school teaching grades 7 to 12.</summary>
    School712 = 5,

    /// <summary>A school teaching kindergarten to grade 12.</summary>
    SchoolK12 = 6,
    MissionBoard = 7,
    Nonprofit = 8,
}
