using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Steeple.Persistence.Configurations;
/// <summary>
/// EF mapping for <see cref="JobOrganization"/> (mirrors 027-jobs.sql column-for-column). The
/// unique key on (OwnerUserId, lower(Name)) is an expression index and lives in the SQL only.
/// </summary>
public class JobOrganizationConfiguration : IEntityTypeConfiguration<JobOrganization>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<JobOrganization> builder)
    {
        builder.ToTable("job_organizations");

        builder.HasKey(o => o.Id);

        builder.Property(o => o.Name).IsRequired().HasMaxLength(200);
        builder.Property(o => o.Kind).HasConversion<int>();
        builder.Property(o => o.Tradition).HasMaxLength(80);
        builder.Property(o => o.Website).HasMaxLength(300);
        builder.Property(o => o.About).HasMaxLength(1500);
        builder.Property(o => o.StatementVersion).HasMaxLength(50);

        builder
            .HasOne(o => o.Owner)
            .WithMany()
            .HasForeignKey(o => o.OwnerUserId)
            .OnDelete(DeleteBehavior.Cascade);

        builder
            .HasOne<User>()
            .WithMany()
            .HasForeignKey(o => o.AffirmedByUserId)
            .OnDelete(DeleteBehavior.SetNull);
    }
}
