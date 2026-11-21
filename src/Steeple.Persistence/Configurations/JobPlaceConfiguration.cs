using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Steeple.Persistence.Configurations;
/// <summary>
/// EF mapping for <see cref="JobPlace"/> (mirrors 027-jobs.sql column-for-column). The unique key
/// on (lower(Town), State) is an expression index and lives in the SQL only.
/// </summary>
public class JobPlaceConfiguration : IEntityTypeConfiguration<JobPlace>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<JobPlace> builder)
    {
        builder.ToTable("job_places");

        builder.HasKey(p => p.Id);

        builder.Property(p => p.Town).IsRequired().HasMaxLength(120);
        builder.Property(p => p.State).IsRequired().HasMaxLength(2).IsFixedLength();
        builder.Property(p => p.AreaKey).HasMaxLength(60);
    }
}
