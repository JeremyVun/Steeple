using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Steeple.Persistence.Configurations;
/// <summary>
/// EF mapping for <see cref="Job"/> (mirrors 027-jobs.sql, 029, 031 and 034 column-for-column). The checks that a
/// role without a place is remote, that hours a week lie from 1 to 80 and that an address has its point live in the SQL only.
/// </summary>
public class JobConfiguration : IEntityTypeConfiguration<Job>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<Job> builder)
    {
        builder.ToTable("jobs");

        builder.HasKey(j => j.Id);

        builder.Property(j => j.Slug).IsRequired().HasMaxLength(160);
        builder.Property(j => j.Title).IsRequired().HasMaxLength(160);
        builder.Property(j => j.RoleType).HasConversion<int>();
        builder.Property(j => j.Employment).HasConversion<int>();
        builder.Property(j => j.HoursNote).HasMaxLength(300);
        builder.Property(j => j.IsRemote).HasDefaultValue(false);
        builder.Property(j => j.AddressLine).HasMaxLength(200);
        builder.Property(j => j.Postcode).HasMaxLength(10);
        builder.Property(j => j.PayMin).HasPrecision(12, 2);
        builder.Property(j => j.PayMax).HasPrecision(12, 2);
        builder.Property(j => j.PayPeriod).HasConversion<int?>();
        builder.Property(j => j.PayText).HasMaxLength(200);
        builder.Property(j => j.NoClosingDate).HasDefaultValue(false);
        builder.Property(j => j.Summary).IsRequired().HasMaxLength(10000);
        builder.Property(j => j.SourceUrl).HasMaxLength(500);
        builder.Property(j => j.Extra).IsRequired().HasColumnType("jsonb").HasDefaultValueSql("'{}'");
        builder.Property(j => j.Status).HasConversion<int>();
        builder.Property(j => j.TakenDownBy).HasMaxLength(100);

        builder.HasIndex(j => j.Slug).IsUnique().HasDatabaseName("UX_jobs_Slug");
        builder.HasIndex(j => j.PublishedAtUtc)
            .IsDescending()
            .HasFilter("\"Status\" = 1")
            .HasDatabaseName("IX_jobs_Open_PublishedAtUtc");
        builder.HasIndex(j => j.OrganizationId);
        builder.HasIndex(j => new { j.ExpiresAtUtc, j.Id }).HasDatabaseName("IX_jobs_Retention");

        builder
            .HasOne(j => j.Organization)
            .WithMany()
            .HasForeignKey(j => j.OrganizationId)
            .OnDelete(DeleteBehavior.Cascade);

        builder
            .HasOne(j => j.Place)
            .WithMany()
            .HasForeignKey(j => j.PlaceId)
            .OnDelete(DeleteBehavior.Restrict);
    }
}
