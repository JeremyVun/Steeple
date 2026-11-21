namespace Steeple.Api.Services.Seo;

/// <summary>
/// Renders the job board's crawler-facing role page (docs/contracts/seo.md, Role pages). Like
/// <see cref="IWebDocumentRenderer"/> it reads the public contract and a <see cref="PublicBase"/>
/// only, and holds no copy of the listed rule.
/// </summary>
public interface IRoleDocumentRenderer
{
    /// <summary>The page for a role the listed rule has already allowed.</summary>
    WebDocument RenderRole(PublicBase publicBase, JobRolePage page);

    /// <summary>
    /// The designed not-found page. One body whether the role is closed, expired, taken down or
    /// was never there, so the response says nothing about why.
    /// </summary>
    WebDocument RenderRoleNotFound();
}
