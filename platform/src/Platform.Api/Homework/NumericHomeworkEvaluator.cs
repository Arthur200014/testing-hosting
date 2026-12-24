using System.Globalization;
using System.Numerics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace TestingHosting.Platform.Homework;

// The exact same pure evaluator is used by the local worker and by contract
// tests. No network, student identity, official grade or database access.
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record NumericHomeworkRubric(int SchemaVersion, string Kind, string ExpectedAnswer, string Tolerance);
public sealed record NumericHomeworkEvidence(string EvaluatorVersion, string Outcome, string? NormalizedAnswer,
    int? SuggestedScorePercent, string MessageCode);

public static class NumericHomeworkEvaluator
{
    public const string Version = "numeric-v1";
    private const int MaxInput = 128;
    private const int MaxDigits = 36;
    private static readonly BigInteger MaxMagnitude = BigInteger.Pow(10, 12);
    private static readonly BigInteger MaxDenominator = BigInteger.Pow(10, 24);
    private static readonly JsonSerializerOptions Wire = new(JsonSerializerDefaults.Web);

    private readonly record struct Rational(BigInteger Numerator, BigInteger Denominator)
    {
        internal static Rational Create(BigInteger n, BigInteger d)
        {
            if (d.Sign < 0) { n = -n; d = -d; }
            var gcd = BigInteger.GreatestCommonDivisor(BigInteger.Abs(n), d);
            return new(n / gcd, d / gcd);
        }
        internal string Text() => Denominator.IsOne ? Numerator.ToString(CultureInfo.InvariantCulture)
            : Numerator.ToString(CultureInfo.InvariantCulture) + "/" + Denominator.ToString(CultureInfo.InvariantCulture);
    }

    private static bool SignedInteger(ReadOnlySpan<char> s, out BigInteger number)
    {
        number = default;
        if (s.IsEmpty || s.Length > MaxDigits + 1) return false;
        int offset = s[0] is '+' or '-' or '−' ? 1 : 0;
        var digits = s[offset..];
        if (digits.IsEmpty || digits.Length > MaxDigits) return false;
        foreach (var ch in digits) if (ch is < '0' or > '9') return false;
        if (!BigInteger.TryParse(digits, NumberStyles.None, CultureInfo.InvariantCulture, out number)) return false;
        if (s[0] is '-' or '−') number = -number;
        return true;
    }

    private static bool Parse(string? raw, out Rational result)
    {
        result = default;
        if (raw is null || raw.Length > MaxInput) return false;
        var s = raw.AsSpan().Trim();
        if (s.IsEmpty) return false;
        BigInteger n, d;
        int slash = s.IndexOf('/');
        if (slash >= 0)
        {
            if (!SignedInteger(s[..slash], out n) || !SignedInteger(s[(slash+1)..], out d) || d.IsZero) return false;
        }
        else
        {
            int offset = s[0] is '+' or '-' or '−' ? 1 : 0;
            var digits = s[offset..];
            int separator = digits.IndexOfAny('.', ',');
            if (separator < 0)
            {
                if (!SignedInteger(s, out n)) return false;
                d = BigInteger.One;
            }
            else
            {
                // Both sides must have digits (except leading zero may be
                // omitted). No grouping separator, exponents, NaN or eval.
                var whole = digits[..separator];
                var fraction = digits[(separator+1)..];
                if (fraction.IsEmpty || whole.Length + fraction.Length > MaxDigits || fraction.Length > 24) return false;
                foreach (var ch in whole) if (ch is < '0' or > '9') return false;
                foreach (var ch in fraction) if (ch is < '0' or > '9') return false;
                var joined = string.Concat(whole, fraction);
                if (!BigInteger.TryParse(joined, NumberStyles.None, CultureInfo.InvariantCulture, out n)) return false;
                if (offset > 0 && s[0] is '-' or '−') n = -n;
                d = BigInteger.Pow(10, fraction.Length);
            }
        }
        result = Rational.Create(n,d);
        return result.Denominator <= MaxDenominator &&
            BigInteger.Abs(result.Numerator) <= MaxMagnitude * result.Denominator;
    }

    public static bool TryNormalizeRubric(NumericHomeworkRubric? input, out NumericHomeworkRubric normalized)
    {
        normalized = null!;
        if (input is null || input.SchemaVersion != 1 || input.Kind != "numeric" ||
            !Parse(input.ExpectedAnswer, out var expected) || !Parse(input.Tolerance, out var tolerance) ||
            tolerance.Numerator.Sign < 0) return false;
        normalized = new(1, "numeric", expected.Text(), tolerance.Text());
        return true;
    }

    public static NumericHomeworkEvidence EvaluateNumeric(string savedAnswer, NumericHomeworkRubric validated)
    {
        if (!TryNormalizeRubric(validated, out var rubric) || rubric != validated ||
            !Parse(rubric.ExpectedAnswer, out var expected) || !Parse(rubric.Tolerance, out var tolerance))
            throw new ArgumentException("Expected a validated canonical numeric rubric.", nameof(validated));
        if (!Parse(savedAnswer, out var actual))
            return new(Version,"manual_review",null,null,"unrecognized_numeric_answer");
        var delta = BigInteger.Abs(actual.Numerator * expected.Denominator - expected.Numerator * actual.Denominator);
        bool match = delta * tolerance.Denominator <= tolerance.Numerator * actual.Denominator * expected.Denominator;
        return new(Version,match?"match":"mismatch",actual.Text(),match?100:0,match?"within_tolerance":"outside_tolerance");
    }

    public static string AnswerSha256(string exactAnswer) =>
        Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(exactAnswer)));

    public static string RubricSha256(NumericHomeworkRubric rubric)
    {
        if (!TryNormalizeRubric(rubric,out var normalized) || normalized != rubric)
            throw new ArgumentException("Expected a validated canonical numeric rubric.", nameof(rubric));
        return Convert.ToHexStringLower(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(rubric,Wire)));
    }
}
