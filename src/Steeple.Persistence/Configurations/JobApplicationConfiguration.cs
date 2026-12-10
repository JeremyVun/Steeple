using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Steeple.Persistence.Configurations;
/// <summary>EF mapping for <see cref="JobApplication"/> (mirrors 027-jobs.sql, 030 and 031 column-for-column).</summary>
public class JobApplicationConfiguration : IEntityTypeConfiguration<JobApplication>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<JobApplication> builder)
    {
        builder.ToTable("job_applications");

        builder.HasKey(a => a.Id);

        builder.Property(a => a.ApplicantName).IsRequired().HasMaxLength(200);
        builder.Property(a => a.ApplicantEmail).IsRequired().HasMaxLength(254);
        builder.Property(a => a.Note).IsRequired().HasMaxLength(4000);
        builder.Property(a => a.ResumeKey).IsRequired().HasMaxLength(300);
        builder.Property(a => a.ResumeFileName).IsRequired().HasMaxLength(200);
        builder.Property(a => a.ResumeContentType).IsRequired().HasMaxLength(100);
        builder.Property(a => a.Extra).IsRequired().HasColumnType("jsonb").HasDefaultValueSql("'{}'");
        builder.Property(a => a.StatementVersion).HasMaxLength(50);
        builder.Property(a => a.Status).HasConversion<int>().HasDefaultValue(JobApplicationStatus.New);

        builder.HasIndex(a => new { a.JobId, a.ApplicantUserId })
            .IsUnique()
            .HasDatabaseName("UX_job_applications_JobId_ApplicantUserId");
        builder.HasIndex(a => new { a.ApplicantUserId, a.CreatedAtUtc });

        // Restrict, not cascade: a row deleted from under its résumé would orphan the file.
        builder
            .HasOne(a => a.Job)
            .WithMany()
            .HasForeignKey(a => a.JobId)
            .OnDelete(DeleteBehavior.Restrict);

        builder
            .HasOne(a => a.Applicant)
            .WithMany()
            .HasForeignKey(a => a.ApplicantUserId)
            .OnDelete(DeleteBehavior.Restrict);
    }
}
