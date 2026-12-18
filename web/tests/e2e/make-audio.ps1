# Speaks each phrase with a built-in Windows voice into a 16 kHz WAV file (local, no network).
param([string]$OutDir)
Add-Type -AssemblyName System.Speech
$phrases = [ordered]@{
  name = 'Shanta Devi'; ppo = '1 2 3 4, 5 6 7 8, 9 0 1 2'; account = '5 0 1 0, 0 2 3 4, 5 6 7 8'
  aadhaar1 = '0 1 2 3'; aadhaar2 = '4 5 6 7'; aadhaar3 = '8 9 0 6'
  dob = 'Fifth March, nineteen fifty two'; mobile = '9 0 0 0, 0 1 2, 3 4 5'
  address = 'Twelve Lake View Road, Mysuru'; yes = 'Yes'; no = 'No'; skip = 'Skip'
  spellfirst = 'N for Nagpur, A for apple, V for van, E for elephant, E for elephant, N for Nagpur'
  spelllast = 'P for parrot, A for apple, T for tiger, I for India, L for lion'
}
New-Item -ItemType Directory -Force $OutDir | Out-Null
$format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$synth.SelectVoice('Microsoft Zira Desktop')
$synth.Rate = -2
foreach ($key in $phrases.Keys) {
  $synth.SetOutputToWaveFile((Join-Path $OutDir "$key.wav"), $format)
  $synth.Speak($phrases[$key])
}
$synth.Dispose()
