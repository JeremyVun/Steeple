namespace Steeple.Persistence.Constants;
/// <summary>The kind of work a job-board role is (design §4); stored as int, sent as a camelCase token.</summary>
public enum JobRoleType
{
    SeniorPastor = 1,
    InterimPastor = 2,
    AssociatePastor = 3,
    Worship = 4,
    Youth = 5,
    Children = 6,
    Chaplain = 7,
    Missions = 8,
    Teacher = 9,
    Faculty = 10,
    SchoolLeader = 11,
    Administration = 12,
    Operations = 13,
    Communications = 14,
    Other = 15,
}
