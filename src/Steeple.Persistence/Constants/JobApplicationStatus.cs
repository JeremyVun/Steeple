namespace Steeple.Persistence.Constants;
/// <summary>The role owner's mark on an application; stored as int, sent as a camelCase token.</summary>
public enum JobApplicationStatus
{
    New = 0,
    Contacted = 1,
    NotAFit = 2,
}
