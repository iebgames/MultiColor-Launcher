; MultiColor Launcher - Inno Setup Script
; Built by IEB Studio

#define MyAppName "MultiColor Launcher"
#define MyAppVersion "1.0.0"
#define MyAppPublisher "IEB Studio"
#define MyAppURL "https://github.com/IEBStudio/multicolor-launcher"
#define MyAppExeName "MultiColor Launcher.exe"

[Setup]
AppId={{A7B3C2D1-E4F5-6789-ABCD-EF0123456789}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}
AppUpdatesURL={#MyAppURL}
DefaultDirName={autopf}\MultiColor Launcher
DefaultGroupName={#MyAppName}
AllowNoIcons=no
PrivilegesRequired=admin
OutputDir=installer_output
OutputBaseFilename=MultiColorLauncher_Setup
SetupIconFile=..\assets\multicolorlogo.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
WizardResizable=no
WizardImageFile=compiler:WizModernImage.bmp
DisableWelcomePage=no
ShowLanguageDialog=yes
LanguageDetectionMethod=uilanguage
DisableDirPage=no
DisableProgramGroupPage=yes
CloseApplications=yes
CloseApplicationsFilter=*{#MyAppExeName}*
RestartApplications=no
VersionInfoVersion={#MyAppVersion}
VersionInfoProductName={#MyAppName}
VersionInfoProductVersion={#MyAppVersion}
VersionInfoCompany={#MyAppPublisher}
VersionInfoDescription={#MyAppName} Installer

[Languages]
Name: "english";    MessagesFile: "compiler:Default.isl";          LicenseFile: ""
Name: "turkish";    MessagesFile: "compiler:Languages\Turkish.isl"
Name: "german";     MessagesFile: "compiler:Languages\German.isl"
Name: "french";     MessagesFile: "compiler:Languages\French.isl"
Name: "spanish";    MessagesFile: "compiler:Languages\Spanish.isl"
Name: "portuguese"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"
Name: "italian";    MessagesFile: "compiler:Languages\Italian.isl"
Name: "dutch";      MessagesFile: "compiler:Languages\Dutch.isl"
Name: "polish";     MessagesFile: "compiler:Languages\Polish.isl"
Name: "russian";    MessagesFile: "compiler:Languages\Russian.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"
Name: "startmenuicon"; Description: "Create Start Menu shortcut"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
; Main application files from electron-builder output
Source: "..\release\win-unpacked\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

; Bedrock bypass resources
Source: "..\resources\bedrock-bypass\*"; DestDir: "{app}\resources\bedrock-bypass"; Flags: ignoreversion recursesubdirs createallsubdirs

; Assets (covers, logos)
Source: "..\assets\*"; DestDir: "{app}\assets"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\{#MyAppExeName}"
Name: "{group}\Uninstall {#MyAppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent runascurrentuser

[UninstallDelete]
Type: filesandordirs; Name: "{localappdata}\MultiColor Launcher"
Type: filesandordirs; Name: "{userappdata}\MultiColor Launcher"

[Code]
procedure InitializeWizard;
begin
  WizardForm.WelcomeLabel2.Caption :=
    'This will install MultiColor Launcher on your computer.' + #13#10 + #13#10 +
    'MultiColor Launcher supports Minecraft Java Edition (cracked),' + #13#10 +
    'Minecraft Bedrock Edition (with bypass), and more.' + #13#10 + #13#10 +
    'Click Next to continue.';
end;

function InitializeSetup(): Boolean;
begin
  Result := True;
end;
