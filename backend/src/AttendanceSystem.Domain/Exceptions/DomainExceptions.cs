namespace AttendanceSystem.Domain.Exceptions;

public sealed class PeriodClosedException : Exception
{
    public PeriodClosedException(string message = "لا يمكن التعديل أو إعادة الاحتساب لأن تاريخ العمل يقع ضمن فترة حضور مقفلة.")
        : base(message) { }
}

public sealed class ImmutableEntityException : Exception
{
    public ImmutableEntityException(string entityName)
        : base($"الكيان {entityName} غير قابل للتعديل أو الحذف (Immutable Append-Only).") { }
}
