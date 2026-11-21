using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;

namespace Steeple.Api.Extensions;

/// <summary>
/// Refuses a caller whose account has been deleted. An access token stays valid for its own
/// lifetime after <c>DELETE /me</c>, so every signed-in job-board route asks the database again
/// (design §14a). A route anyone may call does not ask, and an anonymous caller passes:
/// authorization decides who must be signed in.
/// </summary>
[AttributeUsage(AttributeTargets.Class | AttributeTargets.Method)]
public sealed class RequireActiveAccountAttribute() : TypeFilterAttribute(typeof(ActiveAccountFilter));

/// <summary>Answers <c>401</c>, as for a token that has expired, so a page signs the person out.</summary>
public sealed class ActiveAccountFilter(IIdentityRepository identity) : IAsyncAuthorizationFilter
{
    public async Task OnAuthorizationAsync(AuthorizationFilterContext context)
    {
        var caller = context.HttpContext.User;
        if (caller.Identity?.IsAuthenticated != true
            || context.HttpContext.GetEndpoint()?.Metadata.GetMetadata<IAllowAnonymous>() is not null)
        {
            return;
        }

        var user = await identity.GetUserAsync(caller.GetUserId(), context.HttpContext.RequestAborted);
        if (user is null || user.DeletedAtUtc is not null)
        {
            context.Result = new ChallengeResult();
        }
    }
}
