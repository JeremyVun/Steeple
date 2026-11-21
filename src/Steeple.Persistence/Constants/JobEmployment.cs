namespace Steeple.Persistence.Constants;
/// <summary>The hours and term of a job-board role; stored as int, sent as a camelCase token.</summary>
public enum JobEmployment
{
    FullTime = 1,
    PartTime = 2,
    Interim = 3,
    Bivocational = 4,
    Contract = 5,
}
