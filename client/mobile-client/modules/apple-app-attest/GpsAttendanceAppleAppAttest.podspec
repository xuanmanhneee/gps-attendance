require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name = "GpsAttendanceAppleAppAttest"
  s.version = package["version"]
  s.summary = "Expo native module for Apple App Attest."
  s.license = { :type => "Proprietary" }
  s.author = "GPS Attendance"
  s.homepage = "https://github.com/xuanmanhneee/gps-attendance"
  s.source = { :path => "." }
  s.platform = :ios, "14.0"
  s.source_files = "ios/**/*.{h,m,mm,swift}"
  s.frameworks = "DeviceCheck"
  s.dependency "ExpoModulesCore"
end
