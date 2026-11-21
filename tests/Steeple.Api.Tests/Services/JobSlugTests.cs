namespace Steeple.Api.Tests.Services;

public class JobSlugTests
{
    private static readonly Guid Id = Guid.Parse("c4718fdc-2482-4638-8f74-3422d4eaeb85");

    [Fact]
    public void For_IsTheTitleAndEmployerAsWords_ThenTheFirstSixCharactersOfTheId()
    {
        Assert.Equal(
            "youth-minister-four-mile-run-baptist-church-c4718f",
            JobSlug.For("Youth Minister", "Four Mile Run Baptist Church", Id));
        Assert.Equal(
            "director-of-childrens-ministry-st-andrews-c4718f",
            JobSlug.For("Director of Children’s Ministry", "St. Andrew's", Id));
    }

    [Fact]
    public void For_TwoRolesOfOneTitleAtOneEmployer_DifferByTheirIds()
    {
        var other = Guid.Parse("bed6c037-78db-4be5-80f1-11abea4692ff");

        Assert.NotEqual(JobSlug.For("Organist", "Round Chapel", Id), JobSlug.For("Organist", "Round Chapel", other));
    }

    [Fact]
    public void For_LongestTitleAndEmployer_StillFitsTheColumn()
    {
        var slug = JobSlug.For(new string('a', 160), new string('b', 200), Id);

        Assert.InRange(slug.Length, 1, 160);
        Assert.EndsWith("-c4718f", slug);
    }

    [Fact]
    public void For_NothingSluggable_IsTheIdCharactersAlone()
    {
        Assert.Equal("c4718f", JobSlug.For("牧師", "教會", Id));
    }
}
