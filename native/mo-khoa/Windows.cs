// Hỏi Windows Hello (vân tay, khuôn mặt, mã PIN); máy chưa bật Hello thì hỏi mật khẩu đăng nhập Windows.
// Dùng: mo-khoa.exe <lý do> <số hiệu cửa sổ>. Mã trả về: 0 đúng chủ máy, 1 bị hủy hoặc sai, 2 tài khoản chưa có mật khẩu, 3 không hỏi được.
// Với "--thu": không hiện gì, chỉ kiểm tra các lệnh của Windows gọi được và mật khẩu sai bị từ chối.
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Threading;
using Windows.Foundation;
using Windows.Security.Credentials.UI;

static class MoKhoa
{
    const int Ok = 0, Refused = 1, NoPassword = 2, Unavailable = 3;
    const int MaxTries = 3;
    const int ErrorLogonFailure = 1326, ErrorAccountRestriction = 1327;

    // Giao diện dành cho ứng dụng máy tính, để cửa sổ Hello nằm trên cửa sổ WebCRM.
    [ComImport, Guid("39E050C3-4E74-441A-8DC0-B81104DF949C"), InterfaceType(ComInterfaceType.InterfaceIsIInspectable)]
    interface IUserConsentVerifierInterop
    {
        [return: MarshalAs(UnmanagedType.Interface)]
        object RequestVerificationForWindowAsync(IntPtr window, [MarshalAs(UnmanagedType.HString)] string message, [In] ref Guid iid);
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct CredUiInfo { public int Size; public IntPtr Parent; public string Message; public string Caption; public IntPtr Banner; }

    [DllImport("credui.dll", CharSet = CharSet.Unicode)]
    static extern int CredUIPromptForWindowsCredentialsW(ref CredUiInfo info, int error, ref uint package, IntPtr input, uint inputSize, out IntPtr output, out uint outputSize, IntPtr save, int flags);
    [DllImport("credui.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CredUnPackAuthenticationBufferW(int flags, IntPtr buffer, uint size, StringBuilder user, ref int userSize, StringBuilder domain, ref int domainSize, StringBuilder password, ref int passwordSize);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool LogonUserW(string user, string domain, StringBuilder password, int type, int provider, out IntPtr token);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll", EntryPoint = "RtlZeroMemory")] static extern void Zero(IntPtr memory, UIntPtr size);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

    [STAThread]
    static int Main(string[] args)
    {
        try
        {
            SetProcessDPIAware();
            if (args.Length == 1 && args[0] == "--thu") return SelfTest();
            if (args.Length != 2) return Unavailable;
            IntPtr window = new IntPtr(long.Parse(args[1]));
            int? answer = Hello(args[0], window);
            return answer.HasValue ? answer.Value : Password(args[0], window);
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(error);
            return Unavailable;
        }
    }

    static T Wait<T>(IAsyncOperation<T> operation)
    {
        // Luồng giao diện phải tiếp tục nhận thông điệp trong lúc chờ.
        while (operation.Status == AsyncStatus.Started) { System.Windows.Forms.Application.DoEvents(); Thread.Sleep(30); }
        return operation.GetResults();
    }

    static UserConsentVerificationResult Ask(string reason, IntPtr window)
    {
        var factory = (IUserConsentVerifierInterop)WindowsRuntimeMarshalFactory();
        Guid iid = typeof(IAsyncOperation<UserConsentVerificationResult>).GUID;
        return Wait((IAsyncOperation<UserConsentVerificationResult>)factory.RequestVerificationForWindowAsync(window, reason, ref iid));
    }
    static object WindowsRuntimeMarshalFactory()
    {
        return System.Runtime.InteropServices.WindowsRuntime.WindowsRuntimeMarshal.GetActivationFactory(typeof(UserConsentVerifier));
    }

    /// null: máy chưa bật Windows Hello.
    static int? Hello(string reason, IntPtr window)
    {
        try
        {
            if (Wait(UserConsentVerifier.CheckAvailabilityAsync()) != UserConsentVerifierAvailability.Available) return null;
            switch (Ask(reason, window))
            {
                case UserConsentVerificationResult.Verified: return Ok;
                case UserConsentVerificationResult.Canceled:
                case UserConsentVerificationResult.RetriesExhausted: return Refused;
                default: return null;
            }
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(error);
            return null;
        }
    }

    static int Password(string reason, IntPtr window)
    {
        int error = 0;
        for (int i = 0; i < MaxTries; i++)
        {
            var info = new CredUiInfo { Parent = window, Caption = "WebCRM", Message = reason };
            info.Size = Marshal.SizeOf(info);
            uint package = 0, size;
            IntPtr buffer;
            const int EnumerateCurrentUser = 0x200;
            int result = CredUIPromptForWindowsCredentialsW(ref info, error, ref package, IntPtr.Zero, 0, out buffer, out size, IntPtr.Zero, EnumerateCurrentUser);
            if (result == 1223) return Refused; // ERROR_CANCELLED
            if (result != 0) throw new Win32Exception(result);
            var password = new StringBuilder(1024);
            try
            {
                var user = new StringBuilder(1024);
                var domain = new StringBuilder(1024);
                int a = user.Capacity, b = domain.Capacity, c = password.Capacity;
                if (!CredUnPackAuthenticationBufferW(1, buffer, size, user, ref a, domain, ref b, password, ref c)) throw new Win32Exception();
                error = Check(password);
                if (error == 0) return Ok;
                // Chỉ thử mật khẩu trống khi chính người dùng để trống, vì mỗi lần sai đều tính vào giới hạn khóa tài khoản.
                if (error == ErrorAccountRestriction && password.Length == 0) return NoPassword;
            }
            finally
            {
                for (int k = 0; k < password.Length; k++) password[k] = '\0';
                Zero(buffer, new UIntPtr(size));
                Marshal.FreeCoTaskMem(buffer);
            }
        }
        return Refused;
    }

    /// Luôn kiểm tra với chính tài khoản đang chạy WebCRM, không theo tên mà người dùng gõ. 0 là đúng.
    static int Check(StringBuilder password)
    {
        string[] name = WindowsIdentity.GetCurrent().Name.Split('\\');
        IntPtr token;
        const int Interactive = 2, DefaultProvider = 0;
        bool empty = password.Length == 0;
        if (!LogonUserW(name[name.Length - 1], name.Length > 1 ? name[0] : ".", password, Interactive, DefaultProvider, out token)) return Marshal.GetLastWin32Error();
        CloseHandle(token);
        // Đăng nhập được bằng mật khẩu trống tức là tài khoản không có mật khẩu.
        return empty ? ErrorAccountRestriction : 0;
    }

    static int SelfTest()
    {
        Console.WriteLine("Hello: " + Wait(UserConsentVerifier.CheckAvailabilityAsync()));
        Console.WriteLine("Hỏi Hello khi không có: " + Ask("thử", IntPtr.Zero));
        Console.WriteLine("Mật khẩu trống: " + Check(new StringBuilder()));
        int wrong = Check(new StringBuilder("sai-" + Guid.NewGuid()));
        Console.WriteLine("Mật khẩu sai: " + wrong);
        return wrong == ErrorLogonFailure ? Ok : Unavailable;
    }
}
