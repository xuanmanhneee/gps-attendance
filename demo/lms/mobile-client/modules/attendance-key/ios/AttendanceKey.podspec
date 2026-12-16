Pod::Spec.new do |s|
  s.name = 'AttendanceKey'
  s.version = '1.0.0'
  s.summary = 'GPS Attendance signing key'
  s.author = 'GPS Attendance'
  s.homepage = 'https://github.com/xuanmanhneee/gps-attendance'
  s.license = 'Private'
  s.platform = :ios, '15.1'
  s.swift_version = '5.9'
  s.source = { :git => 'https://github.com/xuanmanhneee/gps-attendance.git' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
